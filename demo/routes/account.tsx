export default function Backup() {
  return <div className="form-page backup">
    <div className="group">
      <p><strong>Cloud Backup</strong>Tracking stays local and works without an account or network connection.</p>
    </div>
    <h2>Optional account</h2>
    <div className="group">
      <p>The iOS app lets you connect an Apple account to create private backups. Nothing uploads until you choose Back Up Now.</p>
      <div className="row">Sign in with Apple and backup are unavailable in the demo.</div>
    </div>
    <small>Changes stay in this tab until you refresh or reset.</small>
  </div>;
}
