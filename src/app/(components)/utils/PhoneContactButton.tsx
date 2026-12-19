"use client";

import { useState } from "react";

import ContactModal from "./ContactModal";

/**
 * A phone number that opens the Call / WhatsApp picker when clicked.
 *
 * The old behaviour was a direct `tel:` link; now every public number shows the
 * same two choices (phone call or WhatsApp) through `ContactModal`. Pass the
 * number and the visible content as children.
 */
export default function PhoneContactButton({
  phone,
  contactName,
  className = "",
  ariaLabel,
  children,
}: {
  phone: string;
  contactName?: string;
  className?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={ariaLabel}
        className={className}
      >
        {children}
      </button>

      <ContactModal
        phone={open ? phone : null}
        contactName={contactName}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
