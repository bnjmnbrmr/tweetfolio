import { createFileRoute } from "@tanstack/react-router";

import {
  Bullets,
  Ext,
  LegalPage,
  LegalSection,
  LINK,
  Mail,
  OperatorBlock,
  Sub,
} from "@/components/legal-page";
import { legalHead, legalPage } from "@/lib/legal";
import { SITE_NAME } from "@/lib/seo";
import { SUBMISSION_RETENTION_DAYS } from "@/lib/submission";
import { SUBMISSION_TOKEN_DAYS } from "@/lib/submission-status";

const PAGE = legalPage("/privacy");

export const Route = createFileRoute("/privacy")({
  head: () => legalHead(PAGE),
  component: PrivacyPage,
});

/**
 * What the archive actually processes, module by module. Every claim here is one the code can be
 * checked against: no accounts, no tracking cookie, no analytics product, a daily Trending counter
 * whose client handle is a hash and never an address, a search limiter that stores only a
 * two-minute hash, and one submission webhook whose entries expire after the retention window in
 * src/lib/submission.ts.
 */
function PrivacyPage() {
  return (
    <LegalPage
      page={PAGE}
      standfirst={
        <>
          <p>
            {SITE_NAME} has no accounts for readers, no tracking cookies and no analytics product.
            This page says exactly what the site processes, where it goes and how long it stays —
            including the parts that talk to a third party: the form that sends a post suggestion
            and the support badge at the top of the archive.
          </p>
          <p>
            If you only read the archive, the site sets no cookie on your device and keeps no
            profile of you. The counts behind the <span className="text-foreground">Trending</span>{" "}
            mark live for the UTC day in a small Cloudflare database, next to a daily hash of the
            address — never the address itself.
          </p>
        </>
      }
    >
      <LegalSection title="Who is responsible">
        <p>
          The controller for the processing described here, within the meaning of Art. 4(7) GDPR,
          is:
        </p>
        <OperatorBlock />
        <p>
          One person runs this site and answers for it. Questions about this policy and requests
          under the rights below go to <Mail />.
        </p>
      </LegalSection>

      <LegalSection title="What this policy covers">
        <p>
          This policy covers {SITE_NAME} at <Ext href="https://tweetfolio.fyi">tweetfolio.fyi</Ext>{" "}
          and its pages, including the submission form and the owner's sign-in for publishing. It
          does not cover X, where the posts were published, the sponsors' websites, or the
          publisher's portfolio at <Ext href="https://bremlo.uk">bremlo.uk</Ext>. Those sites have
          their own policies.
        </p>
      </LegalSection>

      <LegalSection title="Reading the archive: hosting and delivery">
        <p>
          The site runs on Cloudflare Pages. When your browser requests a page, Cloudflare processes
          the technical data every web request carries — your IP address, the address of the page
          and of each file requested, the time, and the browser and device headers you send — to
          deliver the page, keep it fast, and defend it against abuse. Cloudflare may set a strictly
          necessary security cookie at its edge, for example to tell a person from a bot. The site's
          own code sets no cookie for readers.
        </p>
        <p>
          The archive itself — the post rows and the addresses of their media — is kept as one
          cached JSON value in Cloudflare KV, so a fresh server instance does not have to ask the
          post database again. That cache holds no reader data. The same KV namespace also keeps the
          short-lived search counter described below and the status record of a submission you send
          yourself, under its random token.
        </p>
        <Sub title="Provider">
          <p>
            Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, USA —{" "}
            <Ext href="https://www.cloudflare.com/privacypolicy/">cloudflare.com/privacypolicy</Ext>
            . Processing is based on a data processing agreement under Art. 28 GDPR.
          </p>
        </Sub>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — the legitimate
          interest in delivering the site securely and reliably.
        </p>
      </LegalSection>

      <LegalSection title="Interaction counts in the server log">
        <p>
          To decide what is worth curating, the site writes one log line per interaction: a filter
          chosen, a search typed, a post opened, a sponsor card opened. A line holds the event name,
          its few properties — which tag or category was picked, the id of the opened post, the
          sponsor's name and placement, the host of a submitted link — and the timestamp.
        </p>
        <p>
          A search is recorded only as the number of characters typed. There is no cookie, no
          session id, no reader id and no free text in these lines. They are written to the hosting
          provider's log stream and are kept only as long as that provider retains logs, which is
          short and rotates.
        </p>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — the legitimate
          interest in a near-term signal about which parts of the archive readers use.
        </p>
      </LegalSection>

      <LegalSection title="The search limit">
        <p>
          The search endpoint for automated readers, at{" "}
          <span className="text-foreground">/.well-known/search</span>, allows 30 searches a minute
          from one address. To count them without keeping the address, the server hashes the address
          together with the minute (SHA-256, cut to 64 bits) and keeps the counter in Cloudflare KV
          for two minutes; both expire automatically. The address itself is never written, and the
          hash means nothing after its minute.
        </p>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — keeping one
          client from spending the archive&apos;s refresh budget.
        </p>
      </LegalSection>

      <LegalSection title="The Trending count">
        <p>
          The three posts readers open most in a UTC day carry a{" "}
          <span className="text-foreground">Trending</span> mark. To count opens without keeping a
          database of readers, the server makes an opaque handle from the address the host saw: a
          SHA-256 hash of the UTC day and the address, cut to 64 bits. The handle cannot be turned
          back into an address, it means nothing the next day, and the address itself is never
          stored.
        </p>
        <p>
          The counts per post and the handle&apos;s count for the day are kept in a small Cloudflare
          D1 database — part of the same Cloudflare account — until the UTC day ends. The first
          request of a new day deletes the finished day&apos;s rows. The handle exists so one client
          cannot carry a post onto the mark alone: each client gets four counted opens a day, below
          the five-open floor a post needs to be considered.
        </p>
        <p>
          If the database is not reachable, the counts stay in the memory of one server instance and
          disappear when it restarts or the site is deployed; the mark is then a hint rather than a
          shared count.
        </p>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — a public quality
          signal that one script cannot steer.
        </p>
      </LegalSection>

      <LegalSection title="Your shelf">
        <p>
          Saved posts are kept in your own browser's local storage under the key{" "}
          <span className="text-foreground">tweetfolio.shelf</span>, up to 200 ids. They are not
          sent to the server while you browse. If you use “copy link”, the ids travel in the address
          of the link you share — that is the point of the feature, and it is the only time the
          shelf leaves your device. Clearing your browser's site data removes it.
        </p>
        <p>
          The site also keeps one more small value in local storage, under the key{" "}
          <span className="text-foreground">tweetfolio.last-visit</span>: the ids of the posts that
          were on the wall when you last visited, so it can mark what is new since then. It holds no
          name, no address and no link to you, and clearing your browser's site data removes it as
          well.
        </p>
        <p>
          This storage is strictly necessary to provide the shelf and the new-post mark you asked
          for, so it needs no consent under § 25(2) TDDDG. Nothing else is stored on your device.
        </p>
      </LegalSection>

      <LegalSection title="Submitting a post">
        <p>
          The submission form takes one thing: a link to a post. Your browser posts it to this
          site's own endpoint on the same origin; the server then makes one request to the
          submission service at <Ext href="https://grabby.savault.de">grabby.savault.de</Ext> and
          passes on the link — not your IP address, your browser's identification or any cookie,
          none of which the browser ever sends to that service. What arrives there is the link, the
          two JSON headers the request carries, and whatever address this site's server has.
        </p>
        <p>
          The service is used to receive and review suggestions and to keep the form free of spam.
          Because the call is made by the server, a bot check in front of the service meets this
          site's request rather than your browser: if it refuses the call, the form reports that the
          link was not accepted instead of claiming it was.
        </p>
        <p>
          <span className="text-foreground">
            The submission service stores every submitted entry for {SUBMISSION_RETENTION_DAYS} days
            and then deletes it.
          </span>{" "}
          No account and no email address are required to submit, and the archive publishes a
          suggestion only after the curator has chosen it by hand. Mail you send to the inbox is
          kept separately, because an email is a conversation rather than a form entry.
        </p>
        <p>
          When a link goes through, the site keeps it for {SUBMISSION_TOKEN_DAYS} days in its cache
          under a random token, and hands you the address that token makes. That page tells you
          whether the post reached the archive. The token is the only key to the entry: no list of
          submissions exists, and nobody can search it.
        </p>
        <Sub title="Provider">
          <p>
            The submission service at grabby.savault.de, reached over HTTPS from this site's server.
            The submitted link and the server's own request are what arrive; no reader data is
            passed on.
          </p>
        </Sub>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — handling
          suggestions and preventing spam and abuse.
        </p>
      </LegalSection>

      <LegalSection title="Pictures and clips">
        <p>
          A card's picture or clip is served by jsDelivr, a public content delivery network, from
          the archive's public GitHub repository. When your browser loads the media, jsDelivr and
          its network see your IP address, your browser's identification and the page the request
          came from — as any delivery network does. The site sets no cookie for this, and no request
          is made to X to draw a card.
        </p>
        <p>
          The files live in a public repository on GitHub. GitHub serves the files; it does not see
          readers of this site.
        </p>
        <Sub title="Providers">
          <p>
            jsDelivr, operated by Prospect One (Poland), with delivery nodes worldwide —{" "}
            <Ext href="https://www.jsdelivr.com/privacy-policy-jsdelivr-net">
              jsdelivr.com/privacy-policy-jsdelivr-net
            </Ext>
            . GitHub, Inc., 88 Colin P. Kelly Jr. St, San Francisco, CA 94107, USA —{" "}
            <Ext href="https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement">
              GitHub privacy statement
            </Ext>
            .
          </p>
        </Sub>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — serving the
          archive's media from a delivery network instead of calling a third-party API for every
          card.
        </p>
      </LegalSection>

      <LegalSection title="Fonts and scripts">
        <p>
          The typeface is served from this site. There is no Google Fonts, no font CDN, no
          third-party script, no tracking pixel and no embedded player. A card links to X but embeds
          nothing from it: the picture you see is the archive's own copy.
        </p>
        <p>
          One picture comes from outside: the small support badge at the top of the archive is
          loaded from <Ext href="https://buymeatokens.com/">buymeatokens.com</Ext>. That server sees
          your IP address and browser headers like any server does; clicking the badge opens its
          site under its own policy. The site works the same with the badge blocked.
        </p>
      </LegalSection>

      <LegalSection title="Signing in as the publisher">
        <p>
          The publishing page at <span className="text-foreground">/admin</span> is the only part of
          the site with a login, and only the publisher's GitHub account is accepted. Signing in
          goes through GitHub OAuth with the <span className="text-foreground">read:user</span>{" "}
          scope: GitHub tells the site the login, and no password is stored. The session is a signed
          cookie named <span className="text-foreground">tf_admin</span>, valid for seven days,
          HttpOnly, Secure and SameSite=Lax. It exists only for the publisher and is never set for a
          reader.
        </p>
        <p>
          <span className="text-foreground">Legal basis:</span> Art. 6(1)(f) GDPR — protecting the
          publishing function from access by anyone else.
        </p>
      </LegalSection>

      <LegalSection title="The post database and X">
        <p>
          The archive's rows are kept in a Notion database that only the publisher can edit. The
          server reads it; Notion sees the server's requests, not yours, and no reader data is sent
          there. When a post is published, its public preview is read once from X and its media is
          copied to the archive. Reading the archive makes no request to Notion or to X.
        </p>
        <p>
          Clicking a card opens the post on x.com. From that moment X's own privacy policy applies
          to what happens there — the site has no influence over it.
        </p>
        <Sub title="Providers">
          <p>
            Notion Labs, Inc., 2300 Harrison St, San Francisco, CA 94110, USA —{" "}
            <Ext href="https://www.notion.com/privacy">notion.com/privacy</Ext>. X Corp., 1355
            Market St, San Francisco, CA 94103, USA —{" "}
            <Ext href="https://x.com/privacy">x.com/privacy</Ext>.
          </p>
        </Sub>
      </LegalSection>

      <LegalSection title="Advertising and sponsor links">
        <p>
          Sponsor cards are paid placements and are labelled{" "}
          <span className="text-foreground">Ad</span> before the click. Their links carry UTM
          parameters — <span className="text-foreground">utm_source=tweetfolio</span> and the
          sponsor, campaign and placement — so the sponsor can tell in their own analytics that a
          visit came from here. Once you follow the link, the sponsor's site processes your visit
          under its own policy. {SITE_NAME} sets no cookie for this and runs no analytics of its
          own.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          Readers get no cookie from this site: not for analytics, not for advertising, not for
          preferences. The only cookie the site sets is the publisher's sign-in cookie described
          above. There is no consent banner because there is nothing to consent to — no tracking
          storage and no fingerprinting. Cloudflare's edge may set its own strictly necessary
          security cookie, which is what keeps the site available under load.
        </p>
        <p>
          If a future feature needs a non-essential cookie, this page changes first and consent is
          asked where the law requires it.
        </p>
      </LegalSection>

      <LegalSection title="Legal bases">
        <Bullets>
          <li>
            <span className="text-foreground">Art. 6(1)(f) GDPR</span> — hosting and delivery,
            security and abuse prevention, interaction counts, the Trending mark, media delivery,
            the submission form, and protecting the publishing page.
          </li>
          <li>
            <span className="text-foreground">Art. 6(1)(b) GDPR</span> — where a message you send
            turns into a project or sponsorship conversation.
          </li>
          <li>
            <span className="text-foreground">Art. 6(1)(c) GDPR</span> — where a legal obligation
            requires keeping or disclosing something.
          </li>
          <li>
            <span className="text-foreground">§ 25(2) TDDDG</span> — storing your shelf on your
            device, because it is strictly necessary for the function you asked for.
          </li>
        </Bullets>
      </LegalSection>

      <LegalSection title="How long things are kept">
        <Bullets>
          <li>
            <span className="text-foreground">Host logs, including the interaction lines</span> —
            only as long as the hosting provider retains them; they rotate within days.
          </li>
          <li>
            <span className="text-foreground">Trending counts and client handles</span> — in the
            site&apos;s Cloudflare D1 database for the UTC day; deleted on the first request after
            midnight UTC. If the database is unreachable, they stay in one server instance&apos;s
            memory until it restarts.
          </li>
          <li>
            <span className="text-foreground">Search limit counters</span> — in Cloudflare KV for
            two minutes, under a hash of the address and the minute, then expired.
          </li>
          <li>
            <span className="text-foreground">Your shelf</span> — in your browser until you clear
            it; the site never holds a copy.
          </li>
          <li>
            <span className="text-foreground">Submission entries</span> —{" "}
            {SUBMISSION_RETENTION_DAYS} days at the submission service, then deleted.
          </li>
          <li>
            <span className="text-foreground">Submission status links</span> —{" "}
            {SUBMISSION_TOKEN_DAYS} days in the site's cache, then deleted.
          </li>
          <li>
            <span className="text-foreground">The publisher's session cookie</span> — seven days, or
            until sign-out.
          </li>
          <li>
            <span className="text-foreground">Email</span> — as long as needed to answer, then
            deleted unless a legal retention duty applies.
          </li>
        </Bullets>
      </LegalSection>

      <LegalSection title="Who receives data">
        <p>
          Personal data is not sold and is not shared for advertising. It reaches only the service
          providers the site needs to work: Cloudflare for hosting, the archive cache, the search
          counter and the Trending database, GitHub for the repository and the publisher's sign-in,
          Notion for the post database, jsDelivr for media delivery, the submission service for a
          suggested link, buymeatokens.com for the support badge picture, and the publisher's email
          provider for mail you send.
        </p>
        <p>
          Some of these providers are in the United States. Transfers outside the EU/EEA rely on
          appropriate safeguards under Art. 46 GDPR — in particular the EU Standard Contractual
          Clauses and, where a provider is certified, the EU-US Data Privacy Framework. Where a
          provider only serves files and sees no reader account, the transfer is limited to the
          technical request data described above.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          Under the GDPR you can ask for access to your personal data (Art. 15), its rectification
          (Art. 16), its erasure (Art. 17), a restriction of processing (Art. 18), and its
          portability (Art. 20). You can object to processing based on legitimate interest (Art.
          21), and withdraw any consent you have given for the future.
        </p>
        <p>
          Write to <Mail /> for any of these. Be aware of what the design allows: the Trending
          handle is not linked to an identity and the log lines carry no reader id, so I may not be
          able to find “your” entries. I will tell you plainly what I can and cannot do rather than
          guess.
        </p>
        <p>
          You also have the right to complain to a supervisory authority (Art. 77 GDPR). The one
          responsible for this site is Die Landesbeauftragte für den Datenschutz Niedersachsen —{" "}
          <Ext href="https://lfd.niedersachsen.de">lfd.niedersachsen.de</Ext>. You may complain to
          any authority in the EU, including the one where you live.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          The archive is not directed at children, and it asks nothing of them: there is no account,
          no profile and no messaging. A submission form entry should not contain a child's personal
          data, and no such data is knowingly kept.
        </p>
      </LegalSection>

      <LegalSection title="Automated decisions and profiling">
        <p>
          There is none. The Trending mark is a count of opens, not a decision about a person, and
          no profile is built from your reading.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          The date at the top of this page moves whenever the text changes. If a change materially
          affects what is processed, it is described here in plain words and — where the law
          requires it — consent is asked before the change takes effect.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          For anything about privacy on this site, write to <Mail />. For removing a post from the
          archive, the{" "}
          <a href="/takedown" className={LINK}>
            takedown policy
          </a>{" "}
          says what to send.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
