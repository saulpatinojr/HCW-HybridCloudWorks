/**
 * Choose one of an admin Page's tabs, wherever the shell shows them.
 *
 * On a desktop the tabs are buttons in the shell's Tabs sidebar and the Page's
 * own tab bar is hidden; on a phone there is no sidebar and the tab bar is
 * what is on screen. A test that only wants "the Programs tab" should not
 * have to know which, so this clicks whichever of the two is visible.
 */
export async function openTab(page, name) {
  const inSidebar = page
    .getByRole('navigation', { name: 'Tabs' })
    .getByRole('button', { name, exact: true });
  const inPage = page.getByRole('tab', { name, exact: true });
  await inSidebar.or(inPage).filter({ visible: true }).first().click();
}
