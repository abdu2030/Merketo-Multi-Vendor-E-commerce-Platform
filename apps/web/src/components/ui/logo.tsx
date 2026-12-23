import Link from "@/components/ui/link";
import { BRAND } from "@/lib/brand";

export function LogoMark({ className = "h-6 w-[30px]" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={`flex-none ${className}`} viewBox="0 0 30 24">
      <path className="fill-green" d="M3 0h24l3 13a5 5 0 0 1-10 0 5 5 0 0 1-10 0A5 5 0 0 1 0 13zM3 20h24v4H3z" />
      <path className="fill-marigold" d="M11.500 0h7l1.500 13a5 5 0 0 1-10 0z" />
    </svg>
  );
}

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link className="inline-flex items-center gap-2.5" href="/">
      <LogoMark className={small ? "h-[18px] w-[22px]" : "h-[19px] w-6 sm:h-6 sm:w-[30px]"} />
      <span
        className={`font-display font-bold leading-none tracking-[-0.035em] ${small ? "text-xl leading-none" : "text-2xl leading-none sm:text-3xl sm:leading-none"}`}
      >
        {BRAND}
      </span>
    </Link>
  );
}
