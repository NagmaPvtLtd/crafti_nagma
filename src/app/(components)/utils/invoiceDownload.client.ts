/**
 * Downloads an invoice PDF from the given API URL and triggers the browser
 * download. The server builds the PDF from the stored ImageKit images.
 */
export async function downloadInvoicePdf(
  url: string,
  fallbackFileName = "invoice.pdf",
): Promise<void> {
  const response = await fetch(url, { credentials: "include" });

  if (!response.ok) {
    let message = "Could not download the invoice";
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      /* keep the generic message when the body is not JSON */
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const fileName = match ? decodeURIComponent(match[1]) : fallbackFileName;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
