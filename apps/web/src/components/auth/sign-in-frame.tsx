import Link from "@/components/ui/link";
import type { ReactNode } from "react";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Awning } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";

/** The form, and beside it a small picture of a maker at work. */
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
      <div className="px-4 py-10 sm:px-6 lg:grid lg:grid-cols-[432px_400px] lg:justify-center lg:gap-20 lg:py-16 xl:gap-28">
        <div className="mx-auto w-full max-w-[432px]">{children}</div>
        <Photo
          alt="A stall owner checking orders at a desk in her studio"
          className="hidden h-[500px] lg:block [&>img]:object-[60%_50%]"
          src="/images/seller-studio.webp"
        />
      </div>
    </SimpleFrame>
  );
}
