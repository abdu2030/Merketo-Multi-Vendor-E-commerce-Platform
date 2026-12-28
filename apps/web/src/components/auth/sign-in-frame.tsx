import Link from "@/components/ui/link";
import type { ReactNode } from "react";
import { SimpleFrame } from "@/components/shop/simple-frame";
import { Awning } from "@/components/ui/awning";
import { Photo } from "@/components/ui/photo";

/** The form in the middle of one half, and a maker at work in the middle of the other. */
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
      <div className="px-4 py-10 sm:px-6 lg:grid lg:grid-cols-2 lg:px-0 lg:py-16">
        <div className="mx-auto w-full max-w-[432px]">{children}</div>
        <Photo
          alt="A stall owner checking orders at a desk in her studio"
          className="hidden h-[500px] w-[calc(100%-4rem)] max-w-[540px] justify-self-center lg:block [&>img]:object-[60%_42%]"
          src="/images/seller-studio.webp"
        />
      </div>
    </SimpleFrame>
  );
}
