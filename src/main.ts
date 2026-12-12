import './style.css';
import { DeMagiaGame } from './game';

const root = document.getElementById('canvas-root');
if (root) {
  new DeMagiaGame(root);
}
