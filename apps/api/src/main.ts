import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { Logger, ValidationPipe } from "@nestjs/common";
import { ExpressAdapter } from "@nestjs/platform-express";
import { json, NextFunction, Request, Response, urlencoded } from "express";
import helmet from "helmet";
import { setTimeout as wait } from "node:timers/promises";
import { AppModule } from "./app.module";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { ResponseInterceptor } from "./common/interceptors/response.interceptor";
import { createCsrfOriginMiddleware } from "./common/middleware/csrf-origin.middleware";
import { createRateLimitMiddleware } from "./common/middleware/rate-limit.middleware";
import { createRequestLoggingMiddleware, RESPONSE_REQUEST_ID_HEADER } from "./common/middleware/request-logging.middleware";
import { createValidationException } from "./common/validation/validation-errors";
import { createCorsOriginHandler, parseCsvList } from "./config/cors.config";
import { createVisitorReader, isProxy } from "./config/visitor-address";
import { CART_KEY_HEADER } from "./modules/cart/cart-owner";
import { ProblemLogger } from "./modules/problems/problem-logger";
import { ProblemsService } from "./modules/problems/problems.service";

import { SharedRateCounter } from "./common/middleware/shared-rate-counter";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new ExpressAdapter(), {
    bodyParser: false
  });
  const problems = app.get(ProblemsService);
  app.useLogger(new ProblemLogger(problems));
  let stopping: Promise<void> | undefined;
  process.on("uncaughtException", (error) => void (stopping ??= stop(error, problems)));
  const config = app.get(ConfigService);
  const corsOrigins = parseCsvList(
    config.get<string>("CORS_ORIGIN") ?? "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001"
  );
  const shop = config.get<string>("FRONTEND_URL");

  // Every page would only say that it can't reach us, so nobody else can tell.
  if (shop && !corsOrigins.includes(new URL(shop).origin)) {
    new Logger("Settings").error("CORS_ORIGIN doesn't have the address in FRONTEND_URL, so the shop can't use the API.");
  }

  const express = app.getHttpAdapter().getInstance();

  express.disable("x-powered-by");
  express.set("trust proxy", isProxy);
  app.setGlobalPrefix("api");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", "data:", "https:"],
          scriptSrc: ["'none'"],
          styleSrc: ["'none'"],
          connectSrc: ["'self'"]
        }
      }
    })
  );
  app.use(createRequestLoggingMiddleware());
  app.use((_request: Request, response: Response, next: NextFunction) => {
    // Answers can hold someone's cart or address, and prices and stock change all the time.
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  // Before the limit, so that a browser asking whether it may ask doesn't count, and can read why it was refused.
  app.enableCors({
    origin: createCorsOriginHandler(corsOrigins),
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With", "X-CSRF-Token", CART_KEY_HEADER, RESPONSE_REQUEST_ID_HEADER],
    exposedHeaders: ["Retry-After"],
    maxAge: 86_400
  });
  app.use(
    createRateLimitMiddleware({
      keyGenerator: createVisitorReader(config.get<string>("WEB_SERVER_KEY")),
      shared: app.get(SharedRateCounter),
      windowMs: config.get<number>("RATE_LIMIT_WINDOW_MS") ?? 60_000,
      max: config.get<number>("RATE_LIMIT_MAX") ?? 120,
      skipPaths: parseCsvList(
        config.get<string>("RATE_LIMIT_SKIP_PATHS") ?? "/api/checkout/webhooks/stripe"
      )
    })
  );
  app.use(
    createCsrfOriginMiddleware(corsOrigins, {
      exemptPaths: ["/api/checkout/webhooks/stripe"]
    })
  );
  app.use(json({ limit: "10mb", verify: captureRawBody }));
  app.use(urlencoded({ extended: true, limit: "10mb" }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: createValidationException
    })
  );
  app.useGlobalFilters(new HttpExceptionFilter(config.get<string>("NODE_ENV") === "production"));
  app.useGlobalInterceptors(new ResponseInterceptor());

  const port = Number(config.get<string>("PORT") ?? 5000);
  const host = config.get<string>("BIND_HOST");
  if (host) await app.listen(port, host);
  else await app.listen(port);
}

/** After a mistake that nobody caught, the host has to start us again. Whoever repairs it needs to know what it was. */
async function stop(error: Error, problems: ProblemsService) {
  new Logger("The API stopped").fatal(error.stack ?? error.message);
  await Promise.race([problems.save(), wait(5_000)]).catch(() => undefined);
  process.exit(1);
}

function captureRawBody(req: Request & { rawBody?: Buffer }, _res: Response, buffer: Buffer) {
  const route = req.originalUrl.split("?")[0];

  if (route === "/api/checkout/webhooks/stripe") {
    req.rawBody = Buffer.from(buffer);
  }
}

void bootstrap();
