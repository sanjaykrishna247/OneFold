import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignIn } from "../pages/SignIn";

describe("sign-in page", () => {
  it("asks for email and password with the right autocomplete, and never prefills them", () => {
    const html = renderToStaticMarkup(<SignIn onSignedIn={() => undefined} />);
    expect(html).toContain("Sign in to your company file");
    expect(html).toContain('autoComplete="username"');
    expect(html).toMatch(/type="password"[^>]*autocomplete="current-password"/i);
    expect(html).toContain('role="alert"');
    expect(html).not.toMatch(/value="[^"]+"/); // nothing typed in for anyone
    expect(html).not.toMatch(/google/i); // no button that does nothing yet
  });
});
