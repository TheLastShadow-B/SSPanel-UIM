import User from 'reicon-react/icons/User';
import { Icon } from '../../src/components/icon.tsx';
import { Button } from '../../src/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../src/ui/dropdown-menu.tsx';

export function AccountMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="账户菜单" />}>
        <Icon of={User} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem>个人资料</DropdownMenuItem>
        <DropdownMenuItem>通知</DropdownMenuItem>
        <DropdownMenuItem>退出登录</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
