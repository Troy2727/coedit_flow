import type { Language } from '@/components/code/languages';

/** A ready-made interview problem: what goes in the editor, the tests that check it, and a note for the host. */
export type Question = {
  id: string;
  title: string;
  level: 'Easy' | 'Medium' | 'Hard';
  /** What the candidate reads, as comment lines at the top of the code. */
  task: string[];
  /** Only shown in the host's picker. */
  approach: string;
  starter: Record<Language, string>;
  tests: Record<Language, [call: string, expected: string][]>;
};

/** TypeScript and JavaScript call the functions the same way. */
const script = (tests: [string, string][]) => ({ typescript: tests, javascript: tests });

export const questions: Question[] = [
  {
    id: 'pair-sum',
    title: 'Two Sum',
    level: 'Easy',
    task: [
      'Return the positions of the two numbers that add up to target,',
      'smaller position first. There is always exactly one such pair.',
    ],
    approach: 'Walk the list once, remembering where each number was seen. O(n) time, O(n) space.',
    starter: {
      typescript: 'function twoSum(numbers: number[], target: number): number[] {\n  return [];\n}\n',
      javascript: 'function twoSum(numbers, target) {\n  return [];\n}\n',
      python: 'def two_sum(numbers, target):\n    return []\n',
      go: 'func twoSum(numbers []int, target int) []int {\n\treturn []int{}\n}\n',
    },
    tests: {
      ...script([['twoSum([2, 7, 11, 15], 9)', '[0, 1]'], ['twoSum([3, 2, 4], 6)', '[1, 2]'], ['twoSum([3, 3], 6)', '[0, 1]']]),
      python: [['two_sum([2, 7, 11, 15], 9)', '[0, 1]'], ['two_sum([3, 2, 4], 6)', '[1, 2]'], ['two_sum([3, 3], 6)', '[0, 1]']],
      go: [['twoSum([]int{2, 7, 11, 15}, 9)', '[]int{0, 1}'], ['twoSum([]int{3, 2, 4}, 6)', '[]int{1, 2}'], ['twoSum([]int{3, 3}, 6)', '[]int{0, 1}']],
    },
  },
  {
    id: 'brackets',
    title: 'Matching brackets',
    level: 'Easy',
    task: [
      'The text holds only ( ) [ ] { }. Return true if every bracket',
      'is closed by the same kind, in the right order.',
    ],
    approach: 'Push each opening bracket on a stack and match it when a closing one arrives. The stack ends empty. O(n).',
    starter: {
      typescript: 'function isBalanced(text: string): boolean {\n  return false;\n}\n',
      javascript: 'function isBalanced(text) {\n  return false;\n}\n',
      python: 'def is_balanced(text):\n    return False\n',
      go: 'func isBalanced(text string) bool {\n\treturn false\n}\n',
    },
    tests: {
      ...script([["isBalanced('()[]{}')", 'true'], ["isBalanced('([)]')", 'false'], ["isBalanced('((')", 'false']]),
      python: [["is_balanced('()[]{}')", 'True'], ["is_balanced('([)]')", 'False'], ["is_balanced('((')", 'False']],
      go: [['isBalanced("()[]{}")', 'true'], ['isBalanced("([)]")', 'false'], ['isBalanced("((")', 'false']],
    },
  },
  {
    id: 'most-common',
    title: 'Most common number',
    level: 'Easy',
    task: [
      'Return the number that appears most often in a list that is not',
      'empty. On a tie, return the one that appears in the list first.',
    ],
    approach: 'Count each number, then walk the list again and keep the first with the highest count. O(n).',
    starter: {
      typescript: 'function mostCommon(numbers: number[]): number {\n  return 0;\n}\n',
      javascript: 'function mostCommon(numbers) {\n  return 0;\n}\n',
      python: 'def most_common(numbers):\n    return 0\n',
      go: 'func mostCommon(numbers []int) int {\n\treturn 0\n}\n',
    },
    tests: {
      ...script([['mostCommon([1, 3, 3, 2])', '3'], ['mostCommon([5, 4, 4, 5])', '5'], ['mostCommon([7])', '7']]),
      python: [['most_common([1, 3, 3, 2])', '3'], ['most_common([5, 4, 4, 5])', '5'], ['most_common([7])', '7']],
      go: [['mostCommon([]int{1, 3, 3, 2})', '3'], ['mostCommon([]int{5, 4, 4, 5})', '5'], ['mostCommon([]int{7})', '7']],
    },
  },
  {
    id: 'unique-stretch',
    title: 'Longest stretch without repeats',
    level: 'Medium',
    task: ['Return the length of the longest part of the text in which', 'no character appears twice.'],
    approach: 'Slide a window, and move its start past the last place the new character was seen. O(n).',
    starter: {
      typescript: 'function longestUnique(text: string): number {\n  return 0;\n}\n',
      javascript: 'function longestUnique(text) {\n  return 0;\n}\n',
      python: 'def longest_unique(text):\n    return 0\n',
      go: 'func longestUnique(text string) int {\n\treturn 0\n}\n',
    },
    tests: {
      ...script([["longestUnique('abcabcbb')", '3'], ["longestUnique('abba')", '2'], ["longestUnique('')", '0']]),
      python: [["longest_unique('abcabcbb')", '3'], ["longest_unique('abba')", '2'], ["longest_unique('')", '0']],
      go: [['longestUnique("abcabcbb")', '3'], ['longestUnique("abba")', '2'], ['longestUnique("")', '0']],
    },
  },
  {
    id: 'meetings',
    title: 'Merge meeting times',
    level: 'Medium',
    task: [
      'Each meeting is [start, end]. Join the ones that overlap or',
      'touch, and return them ordered by start.',
    ],
    approach: 'Sort by start, then extend the last meeting or add a new one. O(n log n).',
    starter: {
      typescript: 'function mergeTimes(times: number[][]): number[][] {\n  return [];\n}\n',
      javascript: 'function mergeTimes(times) {\n  return [];\n}\n',
      python: 'def merge_times(times):\n    return []\n',
      go: 'func mergeTimes(times [][]int) [][]int {\n\treturn [][]int{}\n}\n',
    },
    tests: {
      ...script([['mergeTimes([[8, 10], [1, 3], [2, 6]])', '[[1, 6], [8, 10]]'], ['mergeTimes([[1, 4], [4, 5]])', '[[1, 5]]'], ['mergeTimes([[1, 9], [2, 3]])', '[[1, 9]]']]),
      python: [['merge_times([[8, 10], [1, 3], [2, 6]])', '[[1, 6], [8, 10]]'], ['merge_times([[1, 4], [4, 5]])', '[[1, 5]]'], ['merge_times([[1, 9], [2, 3]])', '[[1, 9]]']],
      go: [['mergeTimes([][]int{{8, 10}, {1, 3}, {2, 6}})', '[][]int{{1, 6}, {8, 10}}'], ['mergeTimes([][]int{{1, 4}, {4, 5}})', '[][]int{{1, 5}}'], ['mergeTimes([][]int{{1, 9}, {2, 3}})', '[][]int{{1, 9}}']],
    },
  },
  {
    id: 'rain-water',
    title: 'Trapped rain water',
    level: 'Hard',
    task: [
      'Each number is the height of a wall of width 1, side by side.',
      'Return how much water stays between the walls after rain.',
    ],
    approach: 'Move in from both ends, always from the lower side, keeping the tallest wall seen on each. O(n) time, O(1) space.',
    starter: {
      typescript: 'function trappedWater(heights: number[]): number {\n  return 0;\n}\n',
      javascript: 'function trappedWater(heights) {\n  return 0;\n}\n',
      python: 'def trapped_water(heights):\n    return 0\n',
      go: 'func trappedWater(heights []int) int {\n\treturn 0\n}\n',
    },
    tests: {
      ...script([['trappedWater([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1])', '6'], ['trappedWater([4, 2, 0, 3, 2, 5])', '9'], ['trappedWater([3, 2, 1])', '0']]),
      python: [['trapped_water([0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1])', '6'], ['trapped_water([4, 2, 0, 3, 2, 5])', '9'], ['trapped_water([3, 2, 1])', '0']],
      go: [['trappedWater([]int{0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1})', '6'], ['trappedWater([]int{4, 2, 0, 3, 2, 5})', '9'], ['trappedWater([]int{3, 2, 1})', '0']],
    },
  },
  {
    id: 'smallest-window',
    title: 'Smallest window with every letter',
    level: 'Hard',
    task: [
      'Return the shortest part of text that holds every letter of wanted,',
      'repeats included. On a tie, the first one. If there is none, "".',
    ],
    approach: 'Count what is still missing, grow the window to the right, then shrink it from the left while nothing is missing. O(n).',
    starter: {
      typescript: "function smallestWindow(text: string, wanted: string): string {\n  return '';\n}\n",
      javascript: "function smallestWindow(text, wanted) {\n  return '';\n}\n",
      python: "def smallest_window(text, wanted):\n    return ''\n",
      go: 'func smallestWindow(text string, wanted string) string {\n\treturn ""\n}\n',
    },
    tests: {
      ...script([["smallestWindow('ADOBECODEBANC', 'ABC')", "'BANC'"], ["smallestWindow('xayybaax', 'aab')", "'baa'"], ["smallestWindow('a', 'aa')", "''"]]),
      python: [["smallest_window('ADOBECODEBANC', 'ABC')", "'BANC'"], ["smallest_window('xayybaax', 'aab')", "'baa'"], ["smallest_window('a', 'aa')", "''"]],
      go: [['smallestWindow("ADOBECODEBANC", "ABC")', '"BANC"'], ['smallestWindow("xayybaax", "aab")', '"baa"'], ['smallestWindow("a", "aa")', '""']],
    },
  },
];

/** The code a question puts in the editor. */
export function questionCode({ title, task, starter }: Question, language: Language): string {
  const mark = language === 'python' ? '#' : '//';
  return `${[title, ...task].map((line) => `${mark} ${line}`).join('\n')}\n\n${starter[language]}`;
}
