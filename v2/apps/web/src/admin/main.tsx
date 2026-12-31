import './app.css';
import { browser } from '../session/browser.ts';
import { createSession } from '../session/session.ts';
import { startApp } from '../shell/start.tsx';
import { adminApp } from './app.tsx';

startApp(adminApp, createSession(browser()));
