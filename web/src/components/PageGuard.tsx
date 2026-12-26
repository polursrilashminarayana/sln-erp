import { Component, type ReactNode } from 'react';

/** One page failing must not blank the whole ERP: show a message and a way back. */
export default class PageGuard extends Component<{ page: string; text: string; button: string; children: ReactNode }, { err: string }> {
  state = { err: '' };
  static getDerivedStateFromError(e: unknown) { return { err: e instanceof Error ? e.message : String(e) }; }
  componentDidUpdate(p: { page: string }) { if (p.page !== this.props.page && this.state.err) this.setState({ err: '' }); }
  render() {
    if (!this.state.err) return this.props.children;
    return <div className="card warn-card"><h3>⚠ {this.props.text}</h3><p className="small muted">{this.state.err}</p>
      <button className="btn primary" onClick={() => location.reload()}>↻ {this.props.button}</button></div>;
  }
}
