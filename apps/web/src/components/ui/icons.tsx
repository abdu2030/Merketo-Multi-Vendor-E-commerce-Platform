import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ children, className = "", size = 22, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={`flex-none ${className}`}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {children}
    </svg>
  );
}

export function Search(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l5 5" />
    </Icon>
  );
}

export function Person(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1-5 4-7 8-7s7 2 8 7" />
    </Icon>
  );
}

export function Bag(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8h16l-1.500 12h-13z" />
      <path d="M8.500 8a3.500 3.500 0 0 1 7 0" />
    </Icon>
  );
}

export function Menu(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 7h18M3 12h18M3 17h18" />
    </Icon>
  );
}

export function Close(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 5l14 14M19 5L5 19" />
    </Icon>
  );
}

export function ArrowLeft(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14.500 6l-6 6 6 6" />
    </Icon>
  );
}

export function ArrowRight(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.500 6l6 6-6 6" />
    </Icon>
  );
}

export function Truck(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2 7h11v10H2zM13 10h5l4 4v3h-9z" />
      <circle cx="6.500" cy="18" r="1.800" />
      <circle cx="17.500" cy="18" r="1.800" />
    </Icon>
  );
}

export function SendBack(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 14L4 9l5-5M4 9h10a5.500 5.500 0 0 1 0 11h-4" />
    </Icon>
  );
}

export function Card(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 6h18v12H3zM3 10h18M7 15h3" />
    </Icon>
  );
}

export function Check(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12.500l4.500 4.500L19 7.500" />
    </Icon>
  );
}

export function Eye(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2 12s3.500-6.500 10-6.500S22 12 22 12s-3.500 6.500-10 6.500S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  );
}

export function EyeOff(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.500 7.500C2.900 9.400 2 12 2 12s3.500 6.500 10 6.500c1.700 0 3.200-.4 4.500-1M9 5.900c.9-.3 1.900-.4 3-.4 6.500 0 10 6.500 10 6.500s-.8 1.500-2.300 3.100" />
      <path d="M4 4l16 16" />
    </Icon>
  );
}

export function Heart({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Icon fill={filled ? "currentColor" : "none"} {...props}>
      <path d="M12 20.500S3.500 15.500 3.500 9.300A4.600 4.600 0 0 1 12 6.900a4.600 4.600 0 0 1 8.500 2.400C20.500 15.500 12 20.500 12 20.500z" />
    </Icon>
  );
}

export function Star({ filled = true, ...props }: IconProps & { filled?: boolean }) {
  return (
    <Icon fill={filled ? "currentColor" : "none"} {...props}>
      <path d="M12 3l2.700 5.900 6.300.7-4.700 4.300 1.300 6.300-5.600-3.200-5.600 3.200 1.300-6.300L3 9.600l6.300-.7z" />
    </Icon>
  );
}
