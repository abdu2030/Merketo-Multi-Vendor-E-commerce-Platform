-- What to look at once version 2 is live. It only reads, so it can't change anything.
SELECT * FROM (
  SELECT 1 AS step, 'STOP: a database change didn''t finish: ' || migration_name AS what, COALESCE(LEFT(logs, 200), 'no message') AS found
    FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL
  UNION ALL SELECT 2, 'Compare with the number from before: ' || name, amount::text FROM (
    SELECT 'people' AS name, COUNT(*) AS amount FROM users
    UNION ALL SELECT 'stalls', COUNT(*) FROM stores
    UNION ALL SELECT 'products', COUNT(*) FROM products
    UNION ALL SELECT 'orders', COUNT(*) FROM orders
    UNION ALL SELECT 'payments', COUNT(*) FROM payments
    UNION ALL SELECT 'reviews', COUNT(*) FROM reviews
  ) counted
  UNION ALL SELECT 3, 'Pay ' || s.name || ' by hand, because the old shop took this order during the launch: ' || o."orderNumber", '$' || ROUND(SUM(i."totalCents") / 100.0, 2)
    FROM orders o JOIN order_items i ON i."orderId" = o.id AND i."soldCents" IS NULL JOIN stores s ON s.id = i."storeId"
    WHERE o."placedAt" > (SELECT MIN(finished_at) FROM _prisma_migrations WHERE migration_name > '20261223')
    GROUP BY o.id, s.id
  UNION ALL SELECT 4, 'A stall that shoppers can''t see yet. Its owner finds what is missing on the first page for sellers: ' || name, 'closed' FROM stores WHERE status = 'APPROVED' AND "openedAt" IS NULL
  UNION ALL SELECT 5, 'Has no delivery prices, so it sends for free: ' || name, 'free' FROM stores s WHERE status = 'APPROVED' AND "openedAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM delivery_rates r WHERE r."storeId" = s.id)
  UNION ALL SELECT 6, 'Went wrong in the shop, ' || count || ' times: ' || place, LEFT(message, 200) FROM problems
) checks ORDER BY step, what;
