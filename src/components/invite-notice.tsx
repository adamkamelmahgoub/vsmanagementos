/** What happened to an invite email, shown after adding a user or sending the invite again. */
export function InviteNotice({ invited, email, added = false }: { invited: unknown; email: string; added?: boolean }) {
  if (invited === "sent") {
    return (
      <div className="notice notice-ok" role="status">
        {added ? "Agent added. " : ""}Invite email sent to {email}.{added ? " Now set their client, shift and pay." : ""}
      </div>
    );
  }
  if (invited === "failed") {
    return (
      <div className="notice notice-bad" role="alert">
        The login exists, but the invite email could not be sent to {email}. Open their page and choose Send invite again.
      </div>
    );
  }
  return null;
}
