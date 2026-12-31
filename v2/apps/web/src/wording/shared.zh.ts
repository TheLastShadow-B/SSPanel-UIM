import type { ComponentWording } from '../components/wording.ts';
import type { ShellWording } from './create.ts';

/** The words that both apps say the same way. An app that wants to say one differently replaces it in its own file. */
export const componentsZh: ComponentWording = {
  close: '关闭',
  cancel: '取消',
  undo: '撤销',
  undone: '已撤销',
  back: '返回',
  optional: '选填',
  retry: '重试',
  loading: '加载中…',
  notifications: '通知',
  requestId: (id) => `编号 ${id}`,
  problems: {
    noConnection: '连不上服务器。请检查网络后重试。',
    signedOut: '登录已失效，请重新登录。',
    forbidden: '没有权限执行这项操作。',
    notFound: '找不到这项内容，它可能已被删除。',
    conflict: '在你打开之后，有人改过这项内容。请刷新后再试。',
    checkFields: '有内容需要修改，请看标出的地方。',
    tooMany: '操作太频繁了，请稍等片刻再试。',
    server: '服务器出错了，请稍后再试。',
  },
  table: {
    search: '搜索',
    sortBy: '排序',
    sortDefault: '默认顺序',
    ascending: (column) => `${column}，从低到高`,
    descending: (column) => `${column}，从高到低`,
    filter: '筛选',
    count: (shown) => `共 ${shown} 项`,
    hidden: (hidden) => `另有 ${hidden} 项被筛选隐藏。`,
    clearFilters: '清除筛选',
    noMatch: '没有符合条件的内容',
    noMatchHelp: '换个关键词，或者清除筛选。',
    keys: '用上下方向键换行，按 X 选中，按斜杠键搜索。',
    selectAll: '全选',
    selectRow: (name) => `选择 ${name}`,
    selected: (count) => `已选 ${count} 项`,
    clearSelection: '取消选择',
    actions: '对所选内容的操作',
  },
  signIn: {
    title: '请重新登录',
    help: '登录已失效。登录后会继续刚才的操作，已填写的内容不会丢失。',
    account: '账户',
    password: '密码',
    submit: '登录',
    done: '已登录',
    refused: '密码不正确。',
  },
};

export const shellZh: ShellWording = {
  skip: '跳到正文',
  menu: '主菜单',
  openMenu: '打开菜单',
  account: '账户菜单',
  noPage: '没有这个页面',
  noPageHelp: '地址可能写错了，或者页面已经移走。',
  pageFailed: '页面没有加载成功',
};
