"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { WriteDialog } from "@/components/chats/write-to";
import { Dialog } from "@/components/ui/dialog";
import Link from "@/components/ui/link";
import { registerPath, signInPath } from "@/lib/after-sign-in";
import { askAboutProduct, buyerChats } from "@/lib/chats";

/** Asks a stall about something it sells. That takes an account, because the answer has to go somewhere. */
export function AskStall({ product, stall }: { product: { id: string; slug: string; title: string }; stall: string }) {
  const { accessToken } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const title = `Ask ${stall} about ${product.title}`;
  const close = () => setIsOpen(false);

  return (
    <div className="mt-4">
      <button className="link text-left" onClick={() => setIsOpen(true)} type="button">
        Ask {stall} a question
      </button>
      {!isOpen ? null : accessToken ? (
        <WriteDialog
          answer="You find their answer in your messages. We also email it to you, if you’ve confirmed your email address."
          name={stall}
          onClose={close}
          onSend={(text) => askAboutProduct(accessToken, product.id, text)}
          page={buyerChats(accessToken).page}
          title={title}
        />
      ) : (
        <Dialog onClose={close} title={title}>
          <p className="mt-3">Sign in first, so that {stall} can answer you. We bring you back here.</p>
          <div className="mt-6 flex flex-wrap items-center gap-6">
            <Link className="btn" href={signInPath(`products/${product.slug}`)}>
              Sign in
            </Link>
            <Link className="link" href={registerPath(`products/${product.slug}`)}>
              Create an account
            </Link>
          </div>
        </Dialog>
      )}
    </div>
  );
}
