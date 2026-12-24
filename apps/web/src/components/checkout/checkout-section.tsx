/** One step of the checkout page. */
export function CheckoutSection({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <section className="border-t border-line py-7">
      <h2 className="text-2xl">{title}</h2>
      {children}
    </section>
  );
}
