import { pageTitle } from './title.js';

document.title = pageTitle();
const root = document.getElementById('app');
if (root) {
  root.textContent = pageTitle();
}
