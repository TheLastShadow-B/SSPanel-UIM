import type { RawReply } from '../../routing/raw.ts';

const pages = {
  404: {
    colour: 'text-primary',
    heading: '你所尝试访问的页面不存在',
    text: 'Take me home, country roads, to the place, I belong...',
  },
  405: {
    colour: 'text-primary',
    heading: '不允许的请求方式',
    text: 'Wanna try something stupid I see, now go back to the home page.',
  },
  500: {
    colour: 'text-danger',
    heading: '服务器内部错误',
    text: 'Take me home, country roads, to the place, I belong... Oh wait the server is down.',
  },
} as const;

/**
 * The page that answers when no answer for a node can be given. It is the old panel's page for a person, byte for
 * byte, and nobody looks at it, so it does not follow the design of the new pages. `name` is what the panel is called.
 */
export function page(status: keyof typeof pages, name?: string): RawReply {
  const { colour, heading, text } = pages[status];
  const body = `<!doctype html>
<html lang="zh">

<head>
    <meta charset="utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
    <meta name="referrer" content="never">
    <title>${status}${name === undefined ? '' : ` - ${name}`}</title>
    <link rel="icon" href="/favicon.ico">
    <link href="/theme/cafe/app.css?v=1798678080" rel="stylesheet"/>
</head>

<body class="bg-canvas min-h-screen">
<div class="flex min-h-screen items-center justify-center px-4">
    <div class="w-full max-w-md text-center">
        <div class="${colour} text-7xl font-semibold tracking-tight">${status}</div>
        <h1 class="mt-4 text-xl font-semibold tracking-tight">${heading}</h1>
        <p class="text-faint mt-2 text-sm leading-relaxed">
            ${text}
        </p>
        <a href="/" class="btn-primary btn-sm mt-6">返回主页</a>
    </div>
</div>
</body>

</html>
`;
  return { status, headers: [['Content-Type', 'text/html; charset=UTF-8']], body };
}
