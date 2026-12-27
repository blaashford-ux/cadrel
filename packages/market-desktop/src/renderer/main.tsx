import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { trapDialogs } from '@cadrel/ui';

trapDialogs();
import '@cadrel/ui/src/notes.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
