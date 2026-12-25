/** A wrong address below the game's own: without it the framework shows its bare page, with no way to the game. */

import { BUTTON, GO } from './components/ui';

export default function NotFound() {
  return (
    <main className="fixed inset-0 flex items-center justify-center overflow-y-auto bg-ground p-4 text-[14px] leading-normal">
      <div className="flex max-w-[480px] flex-col items-start sheet gap-4 rounded-xl p-5">
        <h1 className="text-[20px] font-bold">There is nothing at this address</h1>
        <a className={`${BUTTON} ${GO} px-4 py-2`} href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/`}>Menu</a>
      </div>
    </main>
  );
}
