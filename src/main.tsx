import { createRoot } from 'react-dom/client';
import { startUsage } from './lib/usage';
import App from './App';
import { ReportView, reportToken } from './components/cloud/ReportView';
import './index.css';

const start = () => {
  startUsage();
  // A published report link (#/r/<token>) shows only that report.
  const token = reportToken(location.hash);
  createRoot(document.getElementById('root')!).render(token ? <ReportView token={token} /> : <App />);
};

// First visit: index.html shows the landing page. The app starts when a link on it opens a view
// (#/sample opens the sample project; #/start opens the app at its welcome screen).
const html = document.documentElement;
if (html.classList.contains('lp-on')) {
  const go = () => {
    window.removeEventListener('hashchange', go);
    const search = location.search.replace(/[?&]about\b/, '').replace(/^&/, '?');
    if (location.hash === '#/start') history.replaceState(null, '', location.pathname + search);
    else if (search !== location.search) history.replaceState(null, '', location.pathname + search + location.hash);
    html.classList.remove('lp-on');
    document.getElementById('landing')?.remove();
    window.scrollTo(0, 0);
    start();
  };
  window.addEventListener('hashchange', go);
} else start();
