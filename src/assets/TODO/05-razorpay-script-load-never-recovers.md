# 05 — A failed Razorpay script load permanently blocks Pay Now

- **Priority:** Medium
- **Area:** Shopper UI / Razorpay Checkout loader
- **Affected files:**
  - `src/utils/Payment/razorpayCheckout.util.ts` (`loadRazorpayCheckout`, lines 9–44)
  - `src/app/(components)/Pages/Dashboard/OrdersClient.tsx` (`handlePay`, lines 357–439)
- **Related tickets:** `07-checkout-failure-state-keeps-lock.md`
- **Status:** Open — verified against code on 2026-12-23

## Code verification (2026-12-23)

- **Result: REAL.** `loadRazorpayCheckout()` in `src/utils/Payment/razorpayCheckout.util.ts` never removes the `<script>` on error or on missing `window.Razorpay`, never resets a shared load promise, and when an existing script tag is found it only attaches `load`/`error` listeners. A dead tag that already fired its event leaves the promise pending forever, so `OrdersClient.tsx` keeps `paying` true.
- Still to do: shared in-flight promise, timeout, remove failed script, retry works without reload.

## Summary

`loadRazorpayCheckout()` injects `<script src="https://checkout.razorpay.com/v1/checkout.js">` and resolves once `window.Razorpay` exists. It has **no failure recovery**: after a failed or unusable script load, the dead `<script>` element stays in the DOM. Every later call finds that same element with `document.querySelector(...)`, attaches `load`/`error` listeners to an element whose load cycle is already finished, and returns a promise that **never settles**.

Because `handlePay()` does `await loadRazorpayCheckout()`, `paying` remains `true` forever after the retry that hits the dead script. The Pay Now button stays disabled for the rest of the page session until the shopper reloads the page.

This is especially likely on flaky mobile networks: script load fails once (or is blocked by an extension/network), the shopper taps Pay Now again, and nothing happens after the first failure toast.

## Current behavior / root cause

`src/utils/Payment/razorpayCheckout.util.ts`:

```ts
if (window.Razorpay) return Promise.resolve();

return new Promise((resolve, reject) => {
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${RAZORPAY_CHECKOUT_SRC}"]`,
  );

  if (existing) {
    existing.addEventListener("load", () => resolve(), { once: true });
    existing.addEventListener(
      "error",
      () => reject(new Error("Could not load Razorpay checkout")),
      { once: true },
    );
    return;
  }

  const script = document.createElement("script");
  // ...
  script.onerror = () => reject(new Error("Could not load Razorpay checkout"));
  document.body.appendChild(script);
});
```

### Failure paths that leave a dead `<script>`

1. **First load fails:** `script.onerror` rejects the promise, but the `<script>` element is never removed. Next call finds `existing`, adds listeners after `error` already fired → promise stays pending forever.
2. **Script loads but does not expose `window.Razorpay`:** `script.onload` rejects (`Razorpay checkout did not load`), but the element stays. Next call waits for `load` again → never resolves.
3. **Existing tag was already loaded/failed before this loader attached:** `existing` is found, but its `load`/`error` event has already fired; listeners never fire → hangs.
4. **Concurrent calls while a slow script is loading:** both calls can attach listeners to the same loading script, which is mostly okay for success, but there is no shared cached promise and no timeout. If the script request hangs indefinitely, both promises hang and `paying` stays true.

`OrdersClient.tsx` `handlePay()`:

- Sets `setPaying(true)` before `await loadRazorpayCheckout()` (lines 360–364).
- `paying` disables/rejects further clicks (`if (paying) return`).
- If the promise never settles, neither `catch` nor `finally`-style reset runs, so the button never becomes usable again.

### Reproduction

1. Open `/dashboard/orders` for an accepted unpaid order.
2. Block `https://checkout.razorpay.com/v1/checkout.js` (DevTools request blocking, offline briefly, or network failure).
3. Click **Pay Now** → error toast appears, `paying` resets to false in `catch`.
4. Unblock the script (back online) and click **Pay Now** again.
5. Expected: script loads and Checkout opens. Actual: `loadRazorpayCheckout()` finds the dead `<script>`, attaches listeners to it, and hangs; the button stays in the loading/disabled state until a full page reload.

Alternative repro: block the script on first click, keep it blocked, click Pay Now a second time — second call also hangs instead of failing fast with an error toast.

## Expected behavior

- A failed script load rejects cleanly **every time** and leaves no poisoned state; the next call injects a fresh script and can succeed.
- Concurrent calls share one in-flight load attempt, so only one `<script>` is injected.
- If an existing script tag is present but `window.Razorpay` is still absent, the loader must not wait forever on a script that already finished loading or failed. Either reuse it only while it is genuinely loading, or remove and re-inject it.
- Add a bounded timeout for script loading (or at least handle `existing` already-settled state) so a hung CDN request fails with a user-visible error instead of leaving `paying` stuck.
- `handlePay` always resets `paying` on failure and can be retried without page reload.
- No changes to the success path, `window.Razorpay` typing, or Checkout options.

## Suggested implementation

### Module-level load state / shared promise

In `razorpayCheckout.util.ts`:

- Keep a module-level `let loadPromise: Promise<void> | null = null;`.
- `loadRazorpayCheckout()`:
  1. Return rejected promise in SSR (`typeof window === "undefined"`).
  2. If `window.Razorpay` exists → return `Promise.resolve()`.
  3. If `loadPromise` exists → return it.
  4. Otherwise create `loadPromise` with a single `new Promise<void>((resolve, reject) => { ... })`, with:
     - optional timeout (e.g. 10–15 seconds; use `window.setTimeout`, clear it on load/error),
     - load success only when `window.Razorpay` is a function; otherwise reject `"Razorpay checkout did not load"` and remove the tag,
     - error/timeout: remove the script element (`script.remove()`) and reset `loadPromise = null` before/while rejecting so the next call can inject a new script.
- Do **not** rely on querying an arbitrary existing `<script>` unless it is known to be in-flight. If supporting an externally injected tag is desired, handle its `readyState` / check `window.Razorpay` after attaching, or simply remove a stale existing tag when `window.Razorpay` is absent and create a fresh script.
- Clear pending timeout on both resolve and reject; also clear the listeners/`onload`/`onerror` handlers to avoid leaks.
- Keep the exported `RAZORPAY_CHECKOUT_TIMEOUT_SECONDS` unchanged (it is for Razorpay Checkout, not script load; see ticket 08).

### `handlePay` resilience

- `OrdersClient.tsx` currently has `try { await loadRazorpayCheckout(); ... } catch { setPaying(false); ... }`. Keep that, and ensure `setPaying(false)` is always reached for loader errors, missing `window.Razorpay`, and `axios` errors.
- Optional: show a specific error message for script load failure (`payFailed` toast is acceptable; admin may confirm whether a dedicated translation key is wanted).

### Documentation

- Update the file JSDoc to describe retry behavior and timeout.
- If any timing constant is added, mention it in `README_PAYMENTS.md` only if it changes shopper-facing payment flow notes (script loader is client-only; likely just a short note in the utility doc).

## Constraints

- Browser-only utility; no server/DB changes.
- Do not create multiple concurrent `<script>` tags for the same URL.
- Do not leave `<script>` tags behind on failure.
- Keep TypeScript types (`window.Razorpay`) and existing export names intact.
- Respect `src/assets/docs/Project_Based/README_PAYMENTS.md` and existing code style.

## Acceptance criteria

- [ ] First load failure rejects (toast shown, `paying` resets to false).
- [ ] After a failed load, a second `loadRazorpayCheckout()` call injects a **new** `<script>` element and resolves when a mocked load exposes `window.Razorpay`.
- [ ] Failed `<script>` elements are removed from the DOM; no stale script remains.
- [ ] Two concurrent `loadRazorpayCheckout()` calls before load completes share one script element and resolve/reject together.
- [ ] If the script loads but does not define `window.Razorpay`, the promise rejects and the tag is removed so a retry works.
- [ ] A hung script request rejects after the configured timeout (if timeout implemented) and can be retried; `paying` never remains stuck.
- [ ] Existing tag present with `window.Razorpay` undefined does not cause a permanently pending promise.
- [ ] Happy path: normal load → Pay Now opens Checkout exactly as before.

## Test plan

1. **First load failure then retry:** in a unit/DOM test (or manual DevTools blocking), make first script load error; assert promise rejects, script removed; mock/allow second load exposing `window.Razorpay`; assert second call resolves and only one new script exists.
2. **Load without global:** make script fire `load` without setting `window.Razorpay`; assert reject, tag removed, retry works.
3. **Concurrent calls:** call `loadRazorpayCheckout()` twice; assert only one `<script>` element is appended; dispatch `load` after setting `window.Razorpay`; both resolve.
4. **Timeout:** mock a script that never fires load/error; assert promise rejects within timeout, tag removed, `loadPromise` reset (a subsequent call injects fresh script).
5. **Already-present stale tag:** put a `<script src="...checkout.js">` in DOM without `window.Razorpay`; call loader; assert it does not hang forever (resolves only if global appears, otherwise rejects/recovers per implementation).
6. **Manual UI:** block script via DevTools, click Pay Now (fails), unblock, click Pay Now again → Checkout opens without reload.

## Out of scope

- Server-side payment lock/timeout durations → ticket 08.
- Client state/lock cleanup after a failed payment or failed verify → ticket 07.
- Razorpay API request timeout (`razorpayRequest`) → ticket 04.

## Questions for admin

> Write your answer directly after each `Answer:` line. If left blank, the implementer should use the recommended option.

1. What timeout should the client script loader use before rejecting (recommended: 10–15 seconds)? Should slow networks get a longer timeout or same?
   **Answer:** decide yourself

2. Do you want a dedicated shopper-facing error message for “could not load payment provider script” (new i18n key) or is the existing generic `payFailed` toast fine? (Recommended: existing generic toast unless you want a translation change.)
   **Answer:** decide yourself
