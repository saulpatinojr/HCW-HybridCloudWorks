/**
 * labs/visitor-lab-choice.js: how a visitor's chosen lab is told to Coder
 * (visitor-coder.js makes the call; visitor-session.js has the header that
 * explains the sessions).
 */
import { VALID_LAB_WORKSPACES } from './visitor-model.js';

/**
 * The part of the create request that says which lab to set up: the
 * template's one parameter, `lab` (lab-host/coder/templates/hcw-lab/main.tf).
 * Without it Coder uses the template's default lab, whatever the visitor
 * picked (LAB-09). Coder's field is `rich_parameter_values`, a list of name
 * and value pairs (codersdk/organizations.go at v2.40.4, CreateWorkspaceRequest).
 * No lab chosen sends nothing, so the default stays. A lab that is not in
 * `VALID_LAB_WORKSPACES` is refused here, before Coder is asked for anything,
 * and the refusal does not repeat the text that was asked for.
 */
export function labParameter(labId) {
  if (labId === undefined || labId === null) return {};
  if (typeof labId !== 'string' || !Object.hasOwn(VALID_LAB_WORKSPACES, labId)) {
    throw new Error('Unknown lab for a visitor workspace');
  }
  return { rich_parameter_values: [{ name: 'lab', value: labId }] };
}
