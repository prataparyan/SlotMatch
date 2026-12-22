export const campusOwner = (code: string) => code.split('-').at(-1)!.toLowerCase() + '_owner';
