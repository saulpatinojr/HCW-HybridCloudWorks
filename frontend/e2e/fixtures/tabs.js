/**
 * Choose one of an admin Page's tabs by its name, on a desktop and on a phone.
 * A window inside the page can have tabs of its own with the same name (an
 * application has its own Evidence); the Page's tabs come first.
 */
export async function openTab(page, name) {
  await page.getByRole('tab', { name, exact: true }).first().click();
}
