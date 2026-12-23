import Link from "@/components/ui/link";
import type { ReactNode } from "react";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Awning } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";

/** The form on one side, and a maker at work on the other. */
export function SignInFrame({ children }: { children: ReactNode }) {
  return (
    <SimpleFrame
      aside={
        <Link className="link text-sm" href="/products">
          Back to the shop
        </Link>
      }
    >
      <Awning />
      <div className="grid flex-1 lg:grid-cols-2">
        <div className="mx-auto w-full max-w-[480px] px-4 py-10 sm:px-6 lg:py-16">{children}</div>
        <Photo
          alt="A stall owner checking orders at a desk in her studio"
          className="hidden lg:block [&>img]:object-[60%_50%]"
          eager
          src="/images/seller-studio.webp"
        />
      </div>
    </SimpleFrame>
  );
}
