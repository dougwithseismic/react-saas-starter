import assert from "node:assert/strict";
import test from "node:test";
import {
  ssoProviderInputSchema,
  ssoProviderSchema,
  ssoSettingsSchema,
} from "@repo/contracts";
import {
  domainCovers,
  domainRecordName,
  domainsOverlap,
  emailDomain,
  idpAddressAllowed,
  isOwnerRole,
  providerIdFor,
  trustsPrivateIdps,
} from "../../src/modules/sso/domain.js";

test("an email's domain routes to the provider for it or a parent domain", () => {
  assert.equal(emailDomain(" Jane@Acme.COM "), "acme.com");
  assert.equal(emailDomain("not-an-email"), null);
  assert.equal(emailDomain("a@b@c.com"), null);
  assert.equal(emailDomain(42), null);
  assert.ok(domainCovers("acme.com", "acme.com"));
  assert.ok(domainCovers("eng.acme.com", "ACME.com"));
  assert.ok(!domainCovers("notacme.com", "acme.com"));
  assert.ok(!domainCovers("acme.com.evil.io", "acme.com"));
  assert.ok(!domainCovers("acme.com", ""));
});

test("the provider id and TXT record name are known before anything is saved", () => {
  assert.equal(providerIdFor("abc"), "org-abc");
  assert.equal(
    domainRecordName("org-abc", "acme.com"),
    "_sso-verification-org-abc.acme.com",
  );
});

test("only owners count as owners", () => {
  assert.ok(isOwnerRole("owner"));
  assert.ok(isOwnerRole("admin, owner"));
  assert.ok(!isOwnerRole("admin"));
  assert.ok(!isOwnerRole("member"));
  assert.ok(!isOwnerRole("co-owner"));
  assert.ok(!isOwnerRole(null));
});

test("discovery fetches only public https hosts or trusted origins", () => {
  assert.ok(idpAddressAllowed("https://acme.okta.com/.well-known/x", []));
  assert.ok(!idpAddressAllowed("http://acme.okta.com/.well-known/x", []));
  assert.ok(!idpAddressAllowed("https://127.0.0.1/x", []));
  assert.ok(!idpAddressAllowed("https://169.254.169.254/latest", []));
  assert.ok(!idpAddressAllowed("https://localhost/x", []));
  assert.ok(!idpAddressAllowed("not a url", []));
  // Only the default https port, and no credentials in the address.
  assert.ok(!idpAddressAllowed("https://acme.okta.com:8443/x", []));
  assert.ok(!idpAddressAllowed("https://acme.okta.com:22/x", []));
  assert.ok(idpAddressAllowed("https://acme.okta.com:443/x", []));
  assert.ok(!idpAddressAllowed("https://user:pw@acme.okta.com/x", []));
  assert.ok(
    idpAddressAllowed("http://10.0.0.5:8080/x", ["http://10.0.0.5:8080"]),
  );
});

test("provider details are checked and normalised, and a view has no secret", () => {
  const parsed = ssoProviderInputSchema.parse({
    issuer: "https://acme.okta.com",
    clientId: "client",
    clientSecret: "test-secret",
    domain: " @Acme.COM. ",
  });
  assert.equal(parsed.domain, "acme.com");
  assert.ok(
    !ssoProviderInputSchema.safeParse({
      issuer: "https://acme.okta.com",
      clientId: "client",
      domain: "not a domain",
    }).success,
  );
  assert.ok(
    !ssoProviderInputSchema.safeParse({
      issuer: "acme.okta.com",
      clientId: "client",
      domain: "acme.com",
    }).success,
  );
  const keys = [
    ...Object.keys(ssoProviderSchema.shape),
    ...Object.keys(ssoSettingsSchema.shape),
  ];
  assert.deepEqual(
    keys.filter((key) => /secret/i.test(key)),
    ["clientSecretSet"],
  );
});

test("two organisations' domains overlap when one is the other or a subdomain of it", () => {
  assert.ok(domainsOverlap("acme.com", "acme.com"));
  assert.ok(domainsOverlap("acme.com", "eng.acme.com"));
  assert.ok(domainsOverlap("Eng.Acme.com", "acme.com"));
  assert.ok(!domainsOverlap("acme.com", "notacme.com"));
  assert.ok(!domainsOverlap("eng.acme.com", "ops.acme.com"));
});

test("private identity providers are trusted only where the SSO plugin fetches them", () => {
  const at = (path: string) => new Request(`http://localhost:4300${path}`);
  // Direct server calls (no request) register and update providers.
  assert.ok(trustsPrivateIdps(undefined));
  assert.ok(trustsPrivateIdps(at("/api/auth/sign-in/sso")));
  assert.ok(trustsPrivateIdps(at("/api/auth/sso/callback/org-abc?code=x")));
  assert.ok(!trustsPrivateIdps(at("/api/auth/sign-in/email")));
  assert.ok(!trustsPrivateIdps(at("/api/auth/sign-in/social")));
  assert.ok(!trustsPrivateIdps(at("/api/auth/sso/callback")));
  assert.ok(!trustsPrivateIdps(at("/api/auth/magic-link/verify")));
});
