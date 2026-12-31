# Remote images in emails: a notice, and loading on request (PRD)

> **Status: implemented** (2026-12-29, PR #731). Issue #708. Supersedes the image and font rule in
> [HTML content](../html-content-change-request.md).

Spec format: [v2](../../README.md#spec-formats)

A received email is shown without its remote images. RAGNA Studio doesn't say so, and the user can't
load them. Newsletters look broken.

This PRD adds a notice above such an email, with a button that loads the images of this one message.
Until then, nothing in an email is loaded from other hosts, as today.

## Problem

- The mail frame allows images and fonts from any host, but it also inherits the policy of the app,
  which allows only the app and the media host. Checked in Chromium with the policy of a production
  build: remote images, backgrounds and fonts are blocked.
- In local development the policy of the app is off, so the images load there. That hid the problem.

## Goals

- The user knows when images are missing, and can load them.
- An email never contacts another host before the user asks for it.
- **Success signal:** a newsletter shows its images after one click, in production.

## Non-goals

- **Always allowing a sender**, or a setting for the instance or organization. Not until it is asked for.
- **Remote fonts.** They stay blocked, also after the click. The text shows in a standard font.
- **Embedded images** (`cid:`). They don't show today. They need the attachment content, not a policy (#732).
- **Hiding the user's IP address** by loading images through the server.

## User stories

Roles: user (with a connected mailbox).

A **remote image** is an image in an email that the browser loads from a host the sender chose.

### US-1 See that images are blocked (P1)

As a user, I want to know when an email has blocked images, so that I don't take it for broken.

- **US-1.1** Given an email with a remote image, when the user opens it, then the image isn't
  requested and a notice above the email says that images were blocked.
- **US-1.2** Given an email without remote images, when the user opens it, then there is no notice.
- **US-1.3** Given an email whose only remote content is a font, when the user opens it, then the font
  isn't requested and there is no notice.

### US-2 Load the images of one message (P1)

As a user, I want to load the images of an email I trust, so that I see it as the sender made it.

- **US-2.1** Given the notice, when the user loads the images, then the remote images of this message
  show and the notice is gone.
- **US-2.2** Given a thread with two emails that have remote images, when the user loads the images of
  one, then those of the other stay blocked.
- **US-2.3** Given a message with loaded images, when the user leaves the thread and opens it again,
  then the images are blocked again.
- **US-2.4** Rule: the notice says that loading the images shows the sender that the email was opened.

## Testing

| Criterion              | Level            | Folder          |
| ---------------------- | ---------------- | --------------- |
| US-1.1, US-1.2, US-1.3 | e2e (Playwright) | `apps/web/e2e/` |
| US-2.1, US-2.2, US-2.3 | e2e (Playwright) | `apps/web/e2e/` |
| US-2.4                 | visual review    |                 |

The browser enforces the policy, so only a browser test proves it. The e2e run uses a production build.
The maintainer checks one newsletter in Firefox and Safari before merge.

## Standards checklist

- **Deletion:** n/a.
- **Retention:** n/a. The choice is not stored.
- **Erasure:** n/a.
- **Docs:** `email/read-and-write` (notice and button), `self-hosting/architecture` (outgoing requests,
  only after the click), `specs/security/headers.md`.

## Decisions

**The mail gets its own page and policy, the policy of the app stays strict.** Allowing all image hosts
for the app is one line, but that policy also stops images in AI answers from calling other hosts.

## Design

- **Page:** a server route in `apps/web` returns an empty HTML page. It sets its own
  `Content-Security-Policy`, in development too:
  `default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`.
  With images allowed, `img-src` is `https: data:` plus `upgrade-insecure-requests`, so `http:` images are
  requested over `https:`. The security module only touches pages that Nuxt renders, so it doesn't
  change this header.
- **Frame:** `EmailContentIframe.vue` loads that page instead of using `srcdoc`, and writes the sanitized
  email into it after the load. The `sandbox` stays as it is, without scripts.
- **Notice:** the browser fires `securitypolicyviolation` on the page for each blocked image, also for CSS
  and table backgrounds. The first one for `img-src` with an `http(s)` address shows the notice. The
  listener is added before the email is written. No parsing of the email is needed.
- **Loading:** the state lives in the message component and is not stored. It switches the frame to the
  page with images allowed.
- **Look:** the existing `Alert` (default variant) with a button, above the email.
- **Proxies:** nothing to change. `frame-ancestors` takes precedence over an `X-Frame-Options` header.
