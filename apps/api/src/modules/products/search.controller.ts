import { Controller, Get, Query } from "@nestjs/common";
import { SuggestQueryDto } from "./dto/suggest-query.dto";
import { ProductsService } from "./products.service";

/** Apart from /products, where "suggestions" could be the web address of a product. */
@Controller("search")
export class SearchController {
  constructor(private readonly productsService: ProductsService) {}

  @Get("suggestions")
  suggest(@Query() { q }: SuggestQueryDto) {
    return this.productsService.suggest(q);
  }
}
