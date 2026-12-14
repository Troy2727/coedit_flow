'use client';

import * as SwitchPrimitive from '@radix-ui/react-switch';

/** An on/off switch. Put it inside a label. */
export function Switch(props: SwitchPrimitive.SwitchProps) {
  return (
    <SwitchPrimitive.Root
      {...props}
      className="group h-7 w-12 shrink-0 rounded-full bg-dark-500 p-[3px] transition-colors focus-visible:!outline-none focus-visible:!ring-2 focus-visible:!ring-blue-400 disabled:opacity-60 data-[state=checked]:bg-blue-500"
    >
      <SwitchPrimitive.Thumb className="block h-full w-[22px] rounded-full bg-white transition-all duration-200 group-active:w-[26px] data-[state=checked]:ml-5 group-active:data-[state=checked]:ml-4" />
    </SwitchPrimitive.Root>
  );
}
