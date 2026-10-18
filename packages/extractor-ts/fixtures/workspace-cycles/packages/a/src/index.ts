import { b } from '@fx/b';
import { helper } from './helper';
import { z } from 'zod';
import type { T } from './types';

export * from './helper';
export const a = [b, helper, z] as unknown as T;
