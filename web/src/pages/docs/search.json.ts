import type { APIRoute } from 'astro';
import { searchSections } from '../../build/docs-pages.ts';

export const GET: APIRoute = () => Response.json(searchSections());
