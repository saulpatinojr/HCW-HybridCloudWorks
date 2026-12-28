/** Choose one of an admin Page's tabs by its name, on a desktop and on a phone. */
export async function openTab(page, name) {
  await page.getByRole('tab', { name, exact: true }).click();
}
