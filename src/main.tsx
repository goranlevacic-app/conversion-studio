import { createRoot } from 'react-dom/client';
import App from './App';
import { ReportView, reportToken } from './components/cloud/ReportView';
import './index.css';

// A published report link (#/r/<token>) shows only that report.
const token = reportToken(location.hash);
createRoot(document.getElementById('root')!).render(token ? <ReportView token={token} /> : <App />);
