import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './style.css';

/** An error while drawing would otherwise leave an empty page. */
class Safe extends Component<{ children: ReactNode }, { broke: boolean }> {
  override state = { broke: false };
  static getDerivedStateFromError() {
    return { broke: true };
  }
  override render() {
    return this.state.broke ? <main className="blank"><p>Something went wrong on this page. <a href="./">Start again</a></p></main> : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>);
