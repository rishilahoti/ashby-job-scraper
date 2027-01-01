export const CONTACT_EMAIL = "rishilahoti99@gmail.com";
export const COFFEE_URL = "https://buymeacoffee.com/rishilahotn";
export const X_HANDLE = "rishii_lahoti";

export function contactMail(subject: string, body?: string) {
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Ashby Jobs: " + subject)}` +
    (body ? `&body=${encodeURIComponent(body)}` : "");
}
