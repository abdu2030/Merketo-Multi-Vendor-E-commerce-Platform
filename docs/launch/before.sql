-- What to look at before version 2 goes live. It only reads, so it can't change anything.
-- Paste all of it into the SQL page of the database (Neon and Supabase both have one) and run it.
WITH cancelled AS (
  -- Version 1 never sent money back when a stall cancelled something, or when somebody changed an order by hand.
  SELECT o."orderNumber",
    CASE WHEN o.status IN ('REFUNDED', 'CANCELLED') THEN o."totalCents" ELSE SUM(i."totalCents") END AS cents
  FROM orders o
  JOIN payments p ON p."orderId" = o.id AND p.status = 'PAID'
  JOIN order_items i ON i."orderId" = o.id AND (o.status IN ('REFUNDED', 'CANCELLED') OR i."sellerFulfillmentStatus" IN ('REFUNDED', 'CANCELLED'))
  GROUP BY o.id
), sold AS (
  SELECT s.name, SUM(i."totalCents") AS cents, COUNT(DISTINCT o.id) AS orders
  FROM order_items i
  JOIN orders o ON o.id = i."orderId" AND o.status NOT IN ('PENDING', 'REFUNDED', 'CANCELLED')
  JOIN stores s ON s.id = i."storeId"
  WHERE i."sellerFulfillmentStatus" NOT IN ('REFUNDED', 'CANCELLED')
  GROUP BY s.id
), options AS (
  SELECT p.title, p."stockQuantity" AS stock, SUM(v."stockQuantity") AS option_stock, MIN(p."priceCents" + v."priceDeltaCents") AS lowest,
    COUNT(*) - COUNT(DISTINCT (v.name, v.value)) AS doubles
  FROM products p JOIN product_variants v ON v."productId" = p.id
  WHERE p.status <> 'ARCHIVED'
  GROUP BY p.id
)
SELECT * FROM (
  SELECT 1 AS step, 'STOP: old payouts. The launch fails until this is 0' AS what, COUNT(*)::text AS found FROM payouts HAVING COUNT(*) > 0
  UNION ALL SELECT 2, 'Look in Stripe whether the buyer got the money back: order ' || "orderNumber", '$' || ROUND(cents / 100.0, 2) FROM cancelled
  UNION ALL SELECT 3, 'We still owe a buyer a refund. It is tried again by itself', COUNT(*)::text FROM payments WHERE "refundReason" IS NOT NULL AND "refundRef" IS NULL HAVING COUNT(*) > 0
  UNION ALL SELECT 4, 'Pay by hand what you agreed with ' || name || ', because the new payouts only count new orders. Orders so far: ' || orders, '$' || ROUND(cents / 100.0, 2) FROM sold
  UNION ALL SELECT 5, 'Can''t be bought any more, because its price isn''t in dollars: ' || title, currency FROM products WHERE UPPER(currency) <> 'USD' AND status <> 'ARCHIVED'
  UNION ALL SELECT 6, 'The stock changes to that of its options: ' || title, stock || ' becomes ' || option_stock FROM options WHERE stock <> option_stock
  UNION ALL SELECT 7, 'An option costs nothing or less, so correct or archive: ' || title, '$' || ROUND(lowest / 100.0, 2) FROM options WHERE lowest < 1
  UNION ALL SELECT 8, 'The same option is there twice, so the stall has to rename one: ' || title, doubles::text FROM options WHERE doubles > 0
  UNION ALL SELECT 9, 'Can sign in as an administrator or support staff: ' || email, role::text FROM users WHERE role IN ('ADMIN', 'SUPPORT')
  UNION ALL SELECT 10, 'Waits for you: stalls that applied', COUNT(*)::text FROM seller_applications WHERE status = 'PENDING'
  UNION ALL SELECT 11, 'Waits for you: products to approve', COUNT(*)::text FROM products WHERE status = 'PENDING_REVIEW'
  UNION ALL SELECT 12, 'Write this down. After the launch it is the same, or more: ' || name, amount::text FROM (
    SELECT 'people' AS name, COUNT(*) AS amount FROM users
    UNION ALL SELECT 'stalls', COUNT(*) FROM stores
    UNION ALL SELECT 'products', COUNT(*) FROM products
    UNION ALL SELECT 'orders', COUNT(*) FROM orders
    UNION ALL SELECT 'payments', COUNT(*) FROM payments
    UNION ALL SELECT 'reviews', COUNT(*) FROM reviews
  ) counted
) checks ORDER BY step, what;
