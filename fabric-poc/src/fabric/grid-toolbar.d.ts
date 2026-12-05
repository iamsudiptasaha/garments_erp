import type { ReactElement } from 'react';
/** @public */
export function useGridSearch(value: string): string;
/** @public */
export function GridSearch(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  sheet?: boolean;
}): ReactElement;
