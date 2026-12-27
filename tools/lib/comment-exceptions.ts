import fs from 'node:fs';
import { isString, mapOf } from '../../web/src/shared/guards.ts';
import { readJson } from '../library/list.ts';
import { inRoot } from './paths.ts';

export const EXEMPT_FILES = 'tools/comments-allowed.json';
export const exemptFiles = readJson(inRoot(EXEMPT_FILES), mapOf(isString));

const LINES_OF_A_FILE_HEADER = 12;

const isLicence = (text: string) => /copyright|\blicen[cs]ed?\b|SPDX/i.test(text);
const isGeneratedNotice = (text: string) => /\b(?:generated|written) by\b.*\b(?:tools|core)\//is.test(text);
const isDirective = (text: string) =>
  /^#!|^\/\/\/ <reference|^\/\*[*\s]*[@#]__PURE__|^\/\*[*\s]*@vite-ignore|^#\s*(?:noqa|type:|syntax=)/.test(text);
const isTypeInJavaScript = (file: string, text: string) =>
  /\.m?js$/.test(file) && /^\/\*\*[\s*]*@(?:type|typedef|param|returns|template|import|satisfies)\b/.test(text);

export function isAllowedComment(file: string, line: number, text: string): boolean {
  return (
    isDirective(text) ||
    isTypeInJavaScript(file, text) ||
    isLicence(text) ||
    (line <= LINES_OF_A_FILE_HEADER && isGeneratedNotice(text))
  );
}

export const staleExemptions = (): string[] => Object.keys(exemptFiles).filter((file) => !fs.existsSync(inRoot(file)));
