import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@cadrel/ui/src/notes.css';
import '@cadrel/ui/src/dialog.css';
import { trapDialogs } from '@cadrel/ui';
import './styles.css';

trapDialogs();

createRoot(document.getElementById('root')!).render(<App />);
