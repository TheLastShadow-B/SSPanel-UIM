import './app.css';
import { browser } from '../session/browser.ts';
import { createSession } from '../session/session.ts';
import { startApp } from '../shell/start.tsx';
import { customerApp } from './app.tsx';

startApp(customerApp, createSession(browser()));
