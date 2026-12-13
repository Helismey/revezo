import type React from 'react';
import {
  House,
  CalendarCheck,
  ListChecks,
  UsersThree,
  ListBullets,
  SquaresFour,
  UserCheck,
  Gear,
  ClipboardText,
  UserCircle,
  Warning,
  PaperPlaneTilt,
  ArrowsLeftRight,
  ChartBar,
  Church,
  type IconProps,
} from './Icons';

/**
 * Mapa único nome do ícone (campo `icon` de MenuItem) para componente. Usado pela barra superior
 * e pela barra inferior: um só lugar evita que um item apareça sem ícone em um dos dois.
 */
export const NAV_ICON_MAP: Record<string, React.ComponentType<IconProps>> = {
  House,
  CalendarCheck,
  ListChecks,
  UsersThree,
  ListBullets,
  SquaresFour,
  UserCheck,
  Gear,
  ClipboardText,
  UserCircle,
  Warning,
  PaperPlaneTilt,
  ArrowsLeftRight,
  ChartBar,
  Church,
};
