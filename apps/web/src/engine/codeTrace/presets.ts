import type { CodeTracePreset } from './types';

export const CODE_TRACE_PRESETS: CodeTracePreset[] = [
  {
    id: 'two-pointer-reverse',
    title: '双指针反转数组',
    desc: '观察左右指针 L / R 步步夹逼与原地交换',
    code: `// 双指针原地反转数组
let arr = [1, 3, 5, 7, 9];
let left = 0;
let right = arr.length - 1;

while (left < right) {
  let temp = arr[left];
  arr[left] = arr[right];
  arr[right] = temp;
  left++;
  right--;
}
console.log('反转完成:', arr.join(','));`,
  },
  {
    id: 'binary-search',
    title: '二分查找',
    desc: '看 left / mid / right 如何每次砍掉一半区间',
    code: `// 有序数组二分查找目标值
let arr = [2, 5, 8, 12, 16, 23, 38, 56];
let target = 23;
let left = 0;
let right = arr.length - 1;
let found = -1;

while (left <= right) {
  let mid = Math.floor((left + right) / 2);
  if (arr[mid] === target) {
    found = mid;
    break;
  } else if (arr[mid] < target) {
    left = mid + 1;
  } else {
    right = mid - 1;
  }
}
console.log('命中下标:', found);`,
  },
  {
    id: 'recursive-factorial',
    title: '递归调用栈剖析',
    desc: '直观追踪阶乘递归的逐层压栈与回溯出栈',
    code: `// 递归阶乘调用栈追踪
function fact(n) {
  if (n <= 1) {
    return 1;
  }
  let sub = fact(n - 1);
  let ans = n * sub;
  return ans;
}

let result = fact(4);
console.log('4! =', result);`,
  },
];
