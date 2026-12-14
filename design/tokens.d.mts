// Types for design/tokens.mjs.
type Pair = [string, string];
export declare const palettes: Record<'light' | 'dark', Record<string, Record<string, string>>>;
export declare const surfaces: Record<'light' | 'dark', Record<string, string>>;
export declare const roles: Record<'background' | 'foreground' | 'card' | 'card-2' | 'popover' | 'popover-foreground' | 'muted' | 'muted-foreground' | 'subtle-foreground' | 'secondary' | 'secondary-foreground' | 'hover' | 'selected' | 'border' | 'border-strong' | 'input' | 'ring' | 'primary' | 'primary-foreground' | 'primary-text' | 'primary-soft' | 'destructive' | 'destructive-foreground' | 'destructive-text' | 'success' | 'success-foreground' | 'success-text' | 'warning' | 'warning-foreground' | 'warning-text' | 'serious' | 'serious-foreground' | 'serious-text' | 'info' | 'info-foreground' | 'info-text', Pair>;
export declare const statusPalettes: Record<'danger' | 'serious' | 'success' | 'warning' | 'info', string>;
export declare const fontSize: Record<string, number>;
export declare const fontFamily: Record<string, string[]>;
export declare const fontWeight: Record<string, number>;
export declare const layout: Record<string, unknown>;
export declare const radius: Record<string, number>;
export declare const shadows: Record<string, Pair>;
export declare const motion: { duration: Record<string, number>; easing: Record<string, string> };
export declare const zIndex: Record<string, number>;
export declare function resolve(ref: string, theme: 'light' | 'dark'): string;
export declare function themeVars(theme: 'light' | 'dark'): string;
export declare function themeCss(): string;
