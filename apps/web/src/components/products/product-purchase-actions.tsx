"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Notice } from "@/components/ui/states";
import { addCartItem } from "@/lib/cart";
import { messageFrom } from "@/lib/format";

const FEW_LEFT = 5;

/** Sits under the price, and stays at the bottom of the screen on phones. */
export function ProductPurchaseActions({ price, productId, stockQuantity }: { price: string; productId: string; stockQuantity: number }) {
  const { accessToken, isLoading, isSessionUnknown, retrySession } = useAuth();
  const [isAdding, setIsAdding] = useState(false);
  const [isAdded, setIsAdded] = useState(false);
  const [error, setError] = useState("");
  const canBuy = stockQuantity > 0;

  const handleAddToCart = async () => {
    if (!accessToken || !canBuy || isAdding) {
      return;
    }

    setIsAdding(true);
    setIsAdded(false);
    setError("");

    try {
      await addCartItem(accessToken, productId, 1);
      setIsAdded(true);
    } catch (caught) {
      setError(messageFrom(caught, "We couldn’t add this to your cart. Please try again."));
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="mt-6">
      <p className="mb-3 text-sm text-muted">
        {!canBuy ? "Sold out. Look again soon." : stockQuantity <= FEW_LEFT ? `Only ${stockQuantity} left` : "In stock"}
      </p>
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper px-4 py-3 lg:static lg:border-0 lg:p-0">
        {isAdded ? (
          <Notice className="mb-3" tone="good">
            It’s in your cart.{" "}
            <Link className="link" href="/cart">
              Go to your cart
            </Link>
          </Notice>
        ) : null}
        {error ? <Notice className="mb-3">{error}</Notice> : null}
        {isSessionUnknown ? <Notice className="mb-3">We couldn’t check whether you’re signed in. Wait a minute, then try again.</Notice> : null}

        {isLoading ? (
          <button className="btn w-full lg:h-[58px] lg:text-lg" disabled type="button">
            One moment...
          </button>
        ) : isSessionUnknown ? (
          <button className="btn w-full lg:h-[58px] lg:text-lg" onClick={retrySession} type="button">
            Try again
          </button>
        ) : !canBuy ? (
          <button className="btn w-full lg:h-[58px] lg:text-lg" disabled type="button">
            Sold out
          </button>
        ) : accessToken ? (
          <button className="btn w-full lg:h-[58px] lg:text-lg" disabled={isAdding} onClick={() => void handleAddToCart()} type="button">
            {isAdding ? "Adding..." : `Add to cart, ${price}`}
          </button>
        ) : (
          <Link className="btn w-full lg:h-[58px] lg:text-lg" href="/login">
            Sign in to buy, {price}
          </Link>
        )}
      </div>
    </div>
  );
}
