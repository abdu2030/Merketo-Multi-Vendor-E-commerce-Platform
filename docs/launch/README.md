# Launching version 2

How to swap the live shop for version 2, in which order, and what to do when something goes wrong. It takes about an hour, and shoppers can keep buying meanwhile.

We practised it on 28 December 2026, on our own computer, with a made-up database in the format of version 1. The database changed in 6 seconds. Nothing got lost, and old accounts, carts, orders, reviews and half-finished payments kept working. We haven't practised on Render, Vercel or Stripe themselves, or with the real database.

## Some days before

1. **Ask the database.** Open the SQL page of the database, paste [before.sql](before.sql) and run it. It only reads.
   - `STOP` means that the launch would fail. Repair that first.
   - Orders under step 2 were cancelled in version 1, which never sent money back. Look each of them up in Stripe. What a buyer didn't get, you can send from the order's page once version 2 runs.
   - Step 4 lists what the stalls sold so far. The new payouts only count new orders, so pay for the old ones by hand.
2. **Look at the settings on Render.**
   - `CORS_ORIGIN` contains the address in `FRONTEND_URL`.
   - `GMAIL_FROM_NAME` is the name that people see as the sender of our emails. It still says Marketo.
   - For real payments, `STRIPE_SECRET_KEY` is a live key and `ALLOW_TEST_STRIPE_KEYS` is `false`. While the key is a test key, it has to be `true`, or the server doesn't start.
   - Compare the other settings with [render.yaml](../../render.yaml). When that file changes on `main`, [Render overwrites](https://render.com/docs/infrastructure-as-code) what somebody changed by hand, and that stopped a deploy on 28 December 2026.
3. **Look at the webhook in Stripe.** It needs all six events in [environment-setup.md](../environment-setup.md). `refund.failed` and `refund.updated` are new.
4. **Say who you are.** Fill in your business's name, address and email address in `apps/web/src/lib/business.ts`, and a few sentences about you. Until then, About, Terms and Privacy show yellow gaps, and the check in step 6 fails.
5. **Let a lawyer read Terms, Privacy and Returns**, somebody who knows the law of Ethiopia. We wrote them from what the shop does, and we aren't lawyers. Ask about the Personal Data Protection Proclamation (1321/2024) in particular: whether you have to register, and whether people's details may be kept on servers outside Ethiopia, as they are now. The pages also say some things that the code doesn't know, so look whether they are still true:
   - Render deletes its log after 7 days. That is [its free plan](https://render.com/docs/logging). Paid plans keep it longer.
   - Vercel, Render, Cloudinary, Google and Stripe work for the shop.
   - People close their own account under "Your details". Someone with a stall, someone who bought without an account, and someone who wants to see what you keep about them writes to you, and you do it by hand. [Closing an account](../closing-an-account.md) says what goes and what stays. Ask the lawyer how long you have to keep where an order was sent, and how long you may.
6. **Tell the sellers** which day it is, and what they do afterwards: set delivery prices, and say which bank account their money goes to. Without delivery prices they send for free, as they do now.

## On the day

Choose a quiet hour. The server goes first, because the old pages work with the new server, but the new pages don't work with the old server.

1. **Save a copy of the database**, at the company that hosts it, and check that it is there.
2. **Run [before.sql](before.sql) again** and keep the answer. The numbers under step 12 are for comparing.
3. **Start the new server.** On Render, open the API's settings, change the branch from `main` to `v2` and deploy. The old server goes on until the new one answers. From here until step 5, the old pages can't sell products with options, and sellers can't send orders or add products. They read that it didn't work, and nothing gets lost. So don't take a long break here.
4. **Compare.** Run [after.sql](after.sql). The numbers are the same, or a little higher when somebody bought something meanwhile.
5. **Bring the new pages.** Merge `v2` into `main` on GitHub. Vercel puts them live in a few minutes.
6. **Look at the shop from outside.** This opens pages and photos, and changes nothing. Every line has to say OK.

   ```powershell
   node apps/api/scripts/check-live.js https://THE-SHOP.vercel.app https://THE-API.onrender.com/api
   ```

7. **Set Render's branch back to `main`.** It deploys the same version once more. Without this step, later repairs don't reach the live shop.
8. **Try it yourself.** Sign in as an administrator, and see whether the menu has **Problems**. It's only there when something broke. Buy something for real, let a seller send it, and give the money back. Check that the emails arrive.

## Afterwards

- Run [after.sql](after.sql) once more. It names orders that the old server took during the launch. Pay those stalls by hand too.
- Look for **Problems** in the evening and on the next days. A buyer's money that already waited before the launch is emailed to you once, right after it.
- Stalls that nobody can see yet are in the list as well. Their owners find what is missing on **Today**, the first page for sellers.

## When something goes wrong

| What | What to do |
| --- | --- |
| The new server doesn't start | Nothing is broken: [Render keeps the old one running](https://render.com/docs/deploys), also when the database changed halfway. Read the end of Render's log. |
| The log says `P3018` or `P3009` | One change to the database didn't work, and Render won't try the next ones. Repair what the log names. Then run `npx prisma migrate resolve --rolled-back NAME-OF-THE-CHANGE` in `apps/api` with the live `DATABASE_URL`, and deploy again. |
| The new pages are wrong | Go back to the old pages with [Instant Rollback](https://vercel.com/docs/instant-rollback) on Vercel. They work with the new server, except for what step 3 says. After that, Vercel doesn't put new versions live by itself until you promote one. |
| The new server is wrong, in the first minutes | Go back to the old one with [a rollback](https://render.com/docs/rollbacks) on Render, and to the old pages on Vercel. The old server works with the changed database. Afterwards, turn auto-deploy on again. |
| The new server is wrong, later | Repair it, and don't go back. As soon as somebody has bought without an account, the old server can't show the lists with that order. |
| Data is wrong | Don't put the copy back in a hurry: it takes away every order since. Repair it with a new change to the database if you can. |
