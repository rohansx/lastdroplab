import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy" };

const CONTACT = "https://github.com/rohansx/lastdroplab/issues/new";   // public, until the domain can receive mail

const kept = [
  ["Your account", "Your email address, the handle you pick, an optional bio, and who invited you if you came from a shared link. Your email is never shown to other people."],
  ["Your password", "Kept in scrambled form by our own sign-in service, not by this site's database."],
  ["Google or GitHub", "If you use one to sign in, our sign-in service gets your basic profile, such as your name, email address and account ID. We use it only to sign you in. We never post for you or read your files, mail or code."],
  ["What you publish", "Challenges, designs, test readings, photos and comments appear with your handle. Location details are removed from photos."],
  ["What you save", "Your votes, follows and bookmarks."],
  ["Which pages get used", "We count a few steps, such as opening a challenge, moving the homepage slider, tapping Share or opening a friend’s dare. Each is counted once a day against a scrambled ID, made from your account if you are signed in. We do not record your settings or how long you stay. There are no advertising or outside tracking tools."],
  ["Your internet address", "Used to stop repeated attempts and deleted within about two days. The server may also keep short technical logs."],
];

const helpers = [
  ["Resend", "Sends our emails, so it handles your address and the message."],
  ["Anthropic", "If you ask the planner for help, your question is sent to its Claude model. We do not keep the question."],
  ["E2B", "Runs simulations. It gets the settings of the model, not your name or email."],
];

const rows = (list: string[][]) => list.map(([name, text]) => <p key={name}><b>{name}.</b> {text}</p>);

export default function Privacy() {
  return (
    <div className="page">
      <div className="panel">
        <small>Last updated 25 December 2026</small>
        <h2 style={{ margin: "12px 0 6px" }}>Privacy</h2>
        <p>You can read everything here without an account. This is what Last Drop Lab keeps when you use it, and why.</p>
        {rows(kept)}
        <h3 style={{ marginTop: 26 }}>Who else handles it</h3>
        <p>We do not sell your information. These services do specific jobs for us:</p>
        {rows(helpers)}
        <h3 style={{ marginTop: 26 }}>Cookies and your browser</h3>
        <p>Cookies keep you signed in. Your browser also stores unfinished test drafts and the random ID used for counting.</p>
        <h3>Your choices</h3>
        <p>
          Every update email has an unsubscribe link. To get a copy of your information, correct it or have your account
          deleted, <a href={CONTACT}>open a request on GitHub</a>. That page is public, so give your handle and leave out
          private details. Copies in backups can last a little longer.
        </p>
      </div>
    </div>
  );
}
