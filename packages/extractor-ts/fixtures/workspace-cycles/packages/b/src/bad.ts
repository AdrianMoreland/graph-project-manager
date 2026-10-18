import fs from 'node:fs';
import path from 'path';
import './style.css';
import missing from './missing';
import stranger from 'not-declared';

export const bad = [fs, path, missing, stranger];
