import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { HelmetProvider } from 'react-helmet-async';
import ArchitectureDetailTemplate from './ArchitectureDetailTemplate';
import { initialBlueprintForm } from '@/components/admin/ArchitectureReviewBoard';
import { PrerenderDataContext } from '@/hooks/prerenderData';

const mockFetchPublicContentItem = vi.fn();

vi.mock('@/lib/publicApi', () => ({
  fetchPublicContentItem: (...args) => mockFetchPublicContentItem(...args),
}));

// The radar needs a real canvas. What it is given is tested beside it.
vi.mock('@/components/widgets/FrameworkRadar', () => ({
  default: ({ data }) => <div data-testid="radar" data-labels={data.labels.join('|')} />,
}));

function renderArchitectureRoute(path, provider) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={`/${provider}/architecture-designs/:slug`}
            element={<ArchitectureDetailTemplate provider={provider} />}
          />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );
}

describe('ArchitectureDetailTemplate — Mini Landing Page (#1084)', () => {
  beforeEach(() => {
    mockFetchPublicContentItem.mockReset();
    mockFetchPublicContentItem.mockResolvedValue(null);
  });

  it('renders /azure/architecture-designs/secure-2-tier-azure with Hero promise, full-width diagram, and 4 doorway panes', async () => {
    renderArchitectureRoute('/azure/architecture-designs/secure-2-tier-azure', 'azure');

    expect(
      await screen.findByRole('heading', { name: 'Secure 2-Tier Application on Azure' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('mini-landing-promise')).toHaveTextContent(
      /Application Gateway with WAF, segmented VNet subnets with NSGs, and a Private Endpoint to Azure SQL/i
    );
    // The drawn diagram takes the place of the strip of boxes, with its source
    // to download and a picture of it in the link preview.
    expect(screen.getByTestId('design-diagram')).toBeInTheDocument();
    expect(screen.queryByTestId('topology-diagram')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download the draw.io file/i })).toHaveAttribute(
      'href',
      '/diagrams/azure/secure-2-tier-azure.drawio'
    );
    await waitFor(() =>
      expect(document.head.querySelector('meta[property="og:image"]')).toHaveAttribute(
        'content',
        'https://hybridcloudworks.com/diagrams/azure/secure-2-tier-azure.png'
      )
    );

    expect(screen.getByTestId('landing-pane-how-it-works')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-key-services')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-security')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-outcome')).toBeInTheDocument();

    // Technical action links in MiniLandingFrame
    expect(screen.getByRole('link', { name: /Landing Zone Builder/i })).toHaveAttribute(
      'href',
      '/tools/landing-zone?preset=secure-2-tier'
    );

    // Overview tab contains "When NOT to Use This Architecture"
    expect(screen.getByTestId('blueprint-when-not-to-use')).toHaveTextContent(
      /A small test or a site with few visitors/i
    );
    // Its long part has not arrived yet, and every tab is there already.
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Overview',
      'Services',
      'Well-Architected',
      'Build it',
      'Cost',
    ]);
  });

  describe('the four doors of a finished design', () => {
    const PAGE = '/azure/architecture-designs/secure-2-tier-azure';
    const press = async (testId) => {
      renderArchitectureRoute(PAGE, 'azure');
      fireEvent.click(await screen.findByTestId(testId));
    };

    it('How it works starts the walk-through on the diagram, again and again', async () => {
      await press('landing-pane-door-how-it-works');
      expect(await screen.findByText('Step 1 of 7:')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
      expect(screen.getByText('Step 2 of 7:')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('landing-pane-door-how-it-works'));
      expect(await screen.findByText('Step 1 of 7:')).toBeInTheDocument();
      // The section a link to #how-it-works lands on.
      expect(document.getElementById('how-it-works')).toBe(screen.getByTestId('design-diagram'));
    });

    it('Key services opens a section for each service', async () => {
      await press('landing-pane-door-key-services');
      const services = await screen.findAllByTestId('design-service');
      expect(services).toHaveLength(9);
      expect(document.getElementById('service-key-vault')).toHaveTextContent(
        /refuses every network but the ingress and web subnets/i
      );
      expect(document.getElementById('services')).not.toBeNull();
    });

    it('Security opens the assessment, with a line and a source for every mark', async () => {
      await press('landing-pane-door-security');
      const assessment = await screen.findByRole('region', { name: 'Well-Architected assessment' });
      expect(assessment).toHaveTextContent('December 28, 2026');
      expect(assessment).not.toHaveTextContent(/human|reviewed by|AI-/i);
      expect(screen.getByRole('link', { name: /SE:04 Separate the parts/ })).toHaveAttribute(
        'href',
        'https://learn.microsoft.com/en-us/azure/well-architected/security/segmentation'
      );
    });

    it('Outcome has two: how to build it, and what it costs', async () => {
      await press('landing-pane-door-outcome');
      const terraform = await screen.findByTestId('design-terraform');
      // It says what was done with the code, and what was not.
      expect(terraform).toHaveTextContent(/has not been applied to a subscription/i);
      expect(terraform).toHaveTextContent(/azurerm_web_application_firewall_policy/);
      expect(screen.getByRole('button', { name: /Download main.tf/ })).toBeInTheDocument();
      expect(screen.getByText(/Import your TLS certificate into the vault/)).toBeInTheDocument();
      // The browser lab claims nothing about the design.
      const lab = screen.getByTestId('blueprint-lab');
      expect(lab).toHaveTextContent(/works on its own small example, not on this design/i);
      expect(lab).not.toHaveTextContent(/validated|verif|engineered/i);
      expect(lab.querySelector('a')).toHaveAttribute(
        'href',
        '/education/labs/terraform-validate-walkthrough'
      );

      fireEvent.click(screen.getByTestId('landing-pane-door-outcome-2'));
      expect(await screen.findByTestId('monthly-total')).toHaveTextContent('$1,218.74');
      expect(screen.getByTestId('blueprint-finops-cost-traps')).toHaveTextContent(
        /Application Gateway.*Capacity Units/i
      );
    });

    it('says nothing was checked of Terraform typed in the admin', async () => {
      mockFetchPublicContentItem.mockResolvedValue({
        type: 'architecture',
        cloudProvider: 'Azure',
        terraformCode: 'resource "azurerm_resource_group" "mine" {}',
      });
      await press('landing-pane-door-outcome');
      const terraform = await screen.findByTestId('design-terraform');
      await waitFor(() => expect(terraform).toHaveTextContent(/"mine"/));
      expect(terraform).not.toHaveTextContent(/terraform validate/i);
    });

    it('opens the part a shared link names, and lets a pressed tab take over', async () => {
      renderArchitectureRoute(`${PAGE}#cost`, 'azure');
      expect(await screen.findByTestId('monthly-cost')).toBeInTheDocument();
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Overview' }), { button: 0 });
      expect(await screen.findByTestId('blueprint-when-not-to-use')).toBeInTheDocument();
      expect(screen.queryByTestId('monthly-cost')).not.toBeInTheDocument();
    });
  });

  it('shows a diagram uploaded in the admin in place of the drawn one', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      type: 'architecture',
      cloudProvider: 'Azure',
      diagramUrl: 'https://example.com/uploaded.png',
    });
    renderArchitectureRoute('/azure/architecture-designs/secure-2-tier-azure', 'azure');

    expect(await screen.findByAltText('Architecture Diagram')).toHaveAttribute(
      'src',
      'https://example.com/uploaded.png'
    );
    expect(screen.queryByTestId('design-diagram')).not.toBeInTheDocument();
  });

  it('leaves the drawn diagram out when the admin rewrote the steps its numbers stand for', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      type: 'architecture',
      cloudProvider: 'Azure',
      howItWorks: ['One step.', 'And another.'],
    });
    renderArchitectureRoute('/azure/architecture-designs/secure-2-tier-azure', 'azure');

    expect(await screen.findByTestId('topology-diagram')).toBeInTheDocument();
    expect(screen.queryByTestId('design-diagram')).not.toBeInTheDocument();
  });

  it('hides empty panes and empty deep-dive tabs instead of rendering placeholder text (#1084 item 3)', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      type: 'architecture',
      // Designs saved from the admin always name their provider (the form
      // defaults to AWS); one with none is not shown off-catalogue (#1624).
      cloudProvider: 'Azure',
      title: 'Minimal Custom Blueprint',
      promise: 'A concise custom pattern with only How It Works populated.',
      howItWorks: ['Ingress hits the edge gateway.', 'Requests route to the private worker pool.'],
      keyServices: [],
      practices: [],
      outcome: [],
      overview: '',
      terraformCode: '',
      deploymentSteps: [],
      estimatedCost: '',
      costAnalysis: {},
    });

    renderArchitectureRoute('/azure/architecture-designs/minimal-custom-blueprint', 'azure');

    expect(
      await screen.findByRole('heading', { name: 'Minimal Custom Blueprint' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-how-it-works')).toBeInTheDocument();

    // Empty panes and trade-offs are omitted
    expect(screen.queryByTestId('landing-pane-key-services')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-pane-security')).not.toBeInTheDocument();
    expect(screen.queryByTestId('landing-pane-outcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('blueprint-when-not-to-use')).not.toBeInTheDocument();
    expect(screen.queryByTestId('blueprint-finops-cost-traps')).not.toBeInTheDocument();

    // Zero placeholder text on the public page
    expect(
      screen.queryByText(/Detailed architecture overview will be loaded from Firestore/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Terraform code will be loaded from Firestore/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Architecture diagram will be displayed here/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText('$500-$2,000')).not.toBeInTheDocument();
    expect(screen.queryByText(/Use Reserved Instances/i)).not.toBeInTheDocument();
  });

  it('accepts promise, howItWorks, keyServices, practices, outcome, whenNotToUse, and finopsCostTraps in initialBlueprintForm (#1084 item 1)', () => {
    const form = initialBlueprintForm({
      title: 'Secure 2-Tier Application on Azure',
      promise: 'Edge WAF + VNet NSGs + Private Endpoint to Azure SQL.',
      howItWorks: ['Step 1', 'Step 2'],
      keyServices: [{ name: 'Application Gateway', icon: 'shield', role: 'WAF v2' }],
      practices: ['Prevention mode WAF'],
      outcome: ['Zero public database exposure'],
      whenNotToUse: [
        {
          condition: 'Single static site',
          reason: 'Over-engineered',
          alternative: 'Azure Storage static website',
        },
      ],
      finopsCostTraps: [
        {
          risk: 'Idle WAF instances',
          impact: '$100+/mo',
          mitigation: 'Autoscale min instances to 1',
        },
      ],
      landingZonePreset: 'secure-2-tier',
      interactiveLabId: 'terraform-validate',
    });

    expect(form.promise).toBe('Edge WAF + VNet NSGs + Private Endpoint to Azure SQL.');
    expect(form.howItWorks).toEqual(['Step 1', 'Step 2']);
    expect(form.keyServices).toEqual([
      { name: 'Application Gateway', icon: 'shield', role: 'WAF v2' },
    ]);
    expect(form.practices).toEqual(['Prevention mode WAF']);
    expect(form.outcome).toEqual(['Zero public database exposure']);
    expect(form.whenNotToUse).toEqual([
      {
        condition: 'Single static site',
        reason: 'Over-engineered',
        alternative: 'Azure Storage static website',
      },
    ]);
    expect(form.finopsCostTraps).toEqual([
      {
        risk: 'Idle WAF instances',
        impact: '$100+/mo',
        mitigation: 'Autoscale min instances to 1',
      },
    ]);
    expect(form.landingZonePreset).toBe('secure-2-tier');
    expect(form.interactiveLabId).toBe('terraform-validate');
  });

  it('renders /gcp/architecture-designs/global-load-balancing with Mini Landing Page elements (#Phase4)', async () => {
    renderArchitectureRoute('/gcp/architecture-designs/global-load-balancing', 'gcp');

    expect(
      await screen.findByRole('heading', { name: 'Global Load Balancing' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('mini-landing-promise')).toHaveTextContent(
      /One anycast address, automatic failover between regions, and Cloud Armor at the edge/i
    );
    expect(screen.getByTestId('design-diagram')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-how-it-works')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-key-services')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-security')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-outcome')).toBeInTheDocument();
  });

  it('renders /finops/architecture-designs/multi-cloud-cost-optimization with Mini Landing Page elements (#Phase4)', async () => {
    renderArchitectureRoute('/finops/architecture-designs/multi-cloud-cost-optimization', 'finops');

    expect(
      await screen.findByRole('heading', { name: 'Multi-Cloud Cost Optimization' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('mini-landing-promise')).toHaveTextContent(
      /One FOCUS cost table that unites Azure, AWS, and Google Cloud billing exports/i
    );
    expect(screen.getByTestId('design-diagram')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-how-it-works')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-key-services')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-security')).toBeInTheDocument();
    expect(screen.getByTestId('landing-pane-outcome')).toBeInTheDocument();
  });

  it('a design from the admin, which has no long part, gets no door or tab that opens on nothing', async () => {
    const { finopsArchitectures } = await import('@/data/architectures');
    mockFetchPublicContentItem.mockResolvedValue({
      ...finopsArchitectures['multi-cloud-cost-optimization'],
      type: 'architecture',
      slug: 'typed-in-the-admin',
      cloudProvider: 'FinOps',
    });
    renderArchitectureRoute('/finops/architecture-designs/typed-in-the-admin', 'finops');
    const overview = expect.stringContaining('#overview');
    expect(await screen.findByTestId('landing-pane-door-how-it-works')).toHaveAttribute(
      'href',
      overview
    );
    expect(screen.getByTestId('landing-pane-door-security')).toHaveAttribute('href', overview);
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).not.toContain('Services');
    expect(tabs).not.toContain('Well-Architected');
  });

  it('guarantees all 25 reference blueprints across Azure, AWS, GCP, and FinOps carry practitioner depth (Stage 5)', async () => {
    const { architecturesByProvider } = await import('@/data/architectures');
    const catalogs = Object.entries(architecturesByProvider);
    expect(catalogs.length).toBe(4);

    let totalCount = 0;
    for (const [provider, catalog] of catalogs) {
      for (const [slug, blueprint] of Object.entries(catalog)) {
        totalCount++;

        // 1. Honest Architectural Trade-Offs (whenNotToUse >= 2)
        expect(
          Array.isArray(blueprint.whenNotToUse),
          `${provider}/${slug} must have whenNotToUse array`
        ).toBe(true);
        expect(
          blueprint.whenNotToUse.length,
          `${provider}/${slug} must have at least 2 whenNotToUse trade-offs`
        ).toBeGreaterThanOrEqual(2);
        for (const item of blueprint.whenNotToUse) {
          expect(typeof item).toBe('string');
          expect(item.trim().length).toBeGreaterThan(15);
        }

        // 2. FinOps Cost Traps (finopsCostTraps >= 2 with service, trap, mitigation)
        expect(
          Array.isArray(blueprint.finopsCostTraps),
          `${provider}/${slug} must have finopsCostTraps array`
        ).toBe(true);
        expect(
          blueprint.finopsCostTraps.length,
          `${provider}/${slug} must have at least 2 finopsCostTraps`
        ).toBeGreaterThanOrEqual(2);
        for (const trap of blueprint.finopsCostTraps) {
          expect(typeof trap.service).toBe('string');
          expect(trap.service.trim().length).toBeGreaterThan(0);
          expect(typeof trap.trap).toBe('string');
          expect(trap.trap.trim().length).toBeGreaterThan(15);
          expect(typeof trap.mitigation).toBe('string');
          expect(trap.mitigation.trim().length).toBeGreaterThan(15);
        }

        // 3. Browser Lab Verification Link
        expect(
          typeof blueprint.interactiveLabId,
          `${provider}/${slug} must specify interactiveLabId`
        ).toBe('string');
        expect(blueprint.interactiveLabId.trim().length).toBeGreaterThan(0);
      }
    }

    expect(totalCount).toBe(25);
  });
});

// #1613 review, #1616 item 3. VMware has no built-in catalogue, so the build
// writes no `/vmware/architecture-designs/<slug>` page and the server answers
// such an address with its 404 page. The browser then renders the route
// itself, and until this fix the template fell back to the AWS catalogue and
// showed an AWS design under the VMware heading.
describe('ArchitectureDetailTemplate — a provider shows only its own designs', () => {
  beforeEach(() => {
    mockFetchPublicContentItem.mockReset();
    mockFetchPublicContentItem.mockResolvedValue(null);
  });

  it('renders the site 404 page for a VMware address carrying an AWS design slug', async () => {
    const { container } = renderArchitectureRoute(
      '/vmware/architecture-designs/data-lake',
      'vmware'
    );

    expect(
      await screen.findByRole('heading', { name: 'This page does not exist.' })
    ).toBeInTheDocument();
    expect(container.querySelector('[data-page="not-found"]')).not.toBeNull();
    expect(screen.queryByText('Data Lake Architecture')).not.toBeInTheDocument();
  });

  it('renders the site 404 page for a slug no catalogue or API document has', async () => {
    const { container } = renderArchitectureRoute(
      '/aws/architecture-designs/no-such-design',
      'aws'
    );

    expect(
      await screen.findByRole('heading', { name: 'This page does not exist.' })
    ).toBeInTheDocument();
    expect(container.querySelector('[data-page="not-found"]')).not.toBeNull();
  });

  it('still renders a VMware design that the API publishes', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      ...initialBlueprintForm,
      type: 'architecture',
      cloudProvider: 'vmware',
      slug: 'vcf-stretched-cluster',
      title: 'VCF Stretched Cluster',
      promise: 'Two sites, one vSAN cluster.',
    });

    renderArchitectureRoute('/vmware/architecture-designs/vcf-stretched-cluster', 'vmware');

    expect(
      await screen.findByRole('heading', { name: 'VCF Stretched Cluster' })
    ).toBeInTheDocument();
  });

  it('does not show an API design published for another provider under the VMware heading', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      ...initialBlueprintForm,
      type: 'architecture',
      cloudProvider: 'aws',
      slug: 'aws-only-design',
      title: 'AWS Only Design',
    });

    renderArchitectureRoute('/vmware/architecture-designs/aws-only-design', 'vmware');

    expect(
      await screen.findByRole('heading', { name: 'This page does not exist.' })
    ).toBeInTheDocument();
    expect(screen.queryByText('AWS Only Design')).not.toBeInTheDocument();
  });

  it('does not show an API design that names no provider under the VMware heading', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      ...initialBlueprintForm,
      type: 'architecture',
      cloudProvider: undefined,
      provider: undefined,
      slug: 'unattributed-design',
      title: 'Unattributed Design',
    });

    renderArchitectureRoute('/vmware/architecture-designs/unattributed-design', 'vmware');

    expect(
      await screen.findByRole('heading', { name: 'This page does not exist.' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Unattributed Design')).not.toBeInTheDocument();
  });

  it('reads the older "Cloud Provider" spelling too, so a legacy AWS design stays off the VMware page', async () => {
    mockFetchPublicContentItem.mockResolvedValue({
      ...initialBlueprintForm,
      type: 'architecture',
      cloudProvider: undefined,
      provider: undefined,
      'Cloud Provider': 'AWS',
      slug: 'legacy-aws-design',
      title: 'Legacy AWS Design',
    });

    renderArchitectureRoute('/vmware/architecture-designs/legacy-aws-design', 'vmware');

    expect(
      await screen.findByRole('heading', { name: 'This page does not exist.' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Legacy AWS Design')).not.toBeInTheDocument();
  });
});

describe('ArchitectureDetailTemplate — a design built from the content manifest (#1628)', () => {
  beforeEach(() => {
    mockFetchPublicContentItem.mockReset();
    mockFetchPublicContentItem.mockResolvedValue(null);
  });

  it('renders a design that exists only in the API whole from its seed, without asking the API again', async () => {
    // The seed is what the manifest route sends for a design: the same
    // fields public/content answers, so the built page is the whole design.
    const seed = {
      'architecture:zero-trust-edge': {
        ...initialBlueprintForm,
        type: 'architecture',
        cloudProvider: 'Azure',
        slug: 'zero-trust-edge',
        title: 'Zero Trust Edge',
        promise: 'Every request is inspected at the edge.',
      },
    };
    render(
      <HelmetProvider>
        <PrerenderDataContext.Provider value={seed}>
          <MemoryRouter initialEntries={['/azure/architecture-designs/zero-trust-edge']}>
            <Routes>
              <Route
                path="/azure/architecture-designs/:slug"
                element={<ArchitectureDetailTemplate provider="azure" />}
              />
            </Routes>
          </MemoryRouter>
        </PrerenderDataContext.Provider>
      </HelmetProvider>
    );

    expect(screen.getByRole('heading', { name: 'Zero Trust Edge' })).toBeInTheDocument();
    expect(screen.getByTestId('mini-landing-promise')).toHaveTextContent(
      'Every request is inspected at the edge.'
    );
    expect(mockFetchPublicContentItem).not.toHaveBeenCalled();
  });
});
