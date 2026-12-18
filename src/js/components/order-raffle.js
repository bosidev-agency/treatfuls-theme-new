/**
 * Order raffle (Bestell-Gewinnspiel): saves the customer's choice as cart
 * attributes. Shopify copies them onto the order, and the Treatfuls tools app
 * adds paid orders with "yes" to the raffle's Google Sheet.
 */
const RAFFLE_ATTRIBUTE = "_order_raffle";
const OPTIN_ATTRIBUTE = "_order_raffle_optin";

async function saveOrderRaffleChoice(raffleId, optIn) {
  const response = await fetch(`${window.Shopify.routes.root}cart/update.js`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      attributes: {
        [RAFFLE_ATTRIBUTE]: raffleId,
        [OPTIN_ATTRIBUTE]: optIn ? "yes" : "no",
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Cart update failed (${response.status})`);
  }
}

/** Whether now is within data-starts-at / data-ends-at (Unix seconds). */
function isRunning(element) {
  const now = Date.now() / 1000;
  const startsAt = Number(element.dataset.startsAt);
  const endsAt = Number(element.dataset.endsAt);
  if (!startsAt || now < startsAt) return false;
  return !endsAt || now < endsAt;
}

const dismissedKey = (raffleId) => `order-raffle-dismissed:${raffleId}`;

/** Whether the popup was left through its CTA in this browser session. */
function isDismissed(raffleId) {
  try {
    return sessionStorage.getItem(dismissedKey(raffleId)) === "1";
  } catch {
    return false;
  }
}

function rememberDismissed(raffleId) {
  try {
    sessionStorage.setItem(dismissedKey(raffleId), "1");
  } catch {
    // Storage unavailable (private mode): the popup may show again.
  }
}

/**
 * Opens once per cart (the section is only rendered while the cart has no
 * choice for the active raffle). "Ja" / "Nein" save the choice; closing
 * counts as "no". Following the CTA saves nothing and keeps the popup closed
 * for the rest of the browser session.
 */
class OrderRafflePopup extends HTMLElement {
  connectedCallback() {
    this.dialog = this.querySelector("dialog");
    this.form = this.querySelector("form");
    this.cta = this.querySelector("[data-order-raffle-cta]");
    this.closeButton = this.querySelector("[data-order-raffle-close]");
    this.raffleId = this.dataset.raffleId;
    this.preview = Boolean(window.Shopify?.designMode);
    if (!this.dialog || !this.form) return;

    this.onSubmit = (event) => {
      event.preventDefault();
      this.decide(event.submitter?.value === "yes");
    };
    this.onCtaClick = () => {
      if (!this.preview && this.raffleId) rememberDismissed(this.raffleId);
    };
    this.onCancel = (event) => {
      event.preventDefault();
      this.decide(false);
    };
    this.onClose = () => this.decide(false);
    this.onBackdropClick = (event) => {
      if (event.target === this.dialog) this.decide(false);
    };
    this.onEditorSelect = (event) => {
      if (event.detail?.sectionId !== this.dataset.sectionId) return;
      if (event.type === "shopify:section:deselect") this.dialog.close();
      else this.open();
    };

    this.form.addEventListener("submit", this.onSubmit);
    this.dialog.addEventListener("cancel", this.onCancel);
    this.dialog.addEventListener("click", this.onBackdropClick);
    this.closeButton?.addEventListener("click", this.onClose);
    this.cta?.addEventListener("click", this.onCtaClick);

    if (this.preview) {
      document.addEventListener("shopify:section:select", this.onEditorSelect);
      document.addEventListener("shopify:section:load", this.onEditorSelect);
      document.addEventListener(
        "shopify:section:deselect",
        this.onEditorSelect,
      );
      return;
    }

    if (!this.raffleId || !isRunning(this) || isDismissed(this.raffleId)) {
      return;
    }
    this.timer = setTimeout(
      () => this.open(),
      Number(this.dataset.delay || 0) * 1000,
    );
  }

  disconnectedCallback() {
    clearTimeout(this.timer);
    this.form?.removeEventListener("submit", this.onSubmit);
    this.dialog?.removeEventListener("cancel", this.onCancel);
    this.dialog?.removeEventListener("click", this.onBackdropClick);
    this.closeButton?.removeEventListener("click", this.onClose);
    this.cta?.removeEventListener("click", this.onCtaClick);
    document.removeEventListener("shopify:section:select", this.onEditorSelect);
    document.removeEventListener("shopify:section:load", this.onEditorSelect);
    document.removeEventListener(
      "shopify:section:deselect",
      this.onEditorSelect,
    );
  }

  open() {
    if (!this.dialog.open) this.dialog.showModal();
  }

  async decide(optIn) {
    this.dialog.close();
    if (this.preview || !this.raffleId || this.decided) return;
    this.decided = true;
    try {
      await saveOrderRaffleChoice(this.raffleId, Boolean(optIn));
    } catch (error) {
      this.decided = false;
      console.error("Order raffle:", error);
    }
  }
}

customElements.define("order-raffle-popup", OrderRafflePopup);
