/**
 * Shown on a Page whose own Cosmos DB container (its table in the site's
 * database) does not exist yet, with the one step that creates it. Used by
 * the Session catalog and the Cert tracker, so the steps are written once.
 */
import React from 'react';
import { Database } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';

/** The runs list of the workspace that holds the estate's Terraform. */
const RUNS_URL = 'https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs';

/**
 * @param {object} props
 * @param {string} props.title the headline, naming the Page
 * @param {string} props.keeps what is kept there: "The catalog keeps its entries"
 * @param {string} props.container the container's name
 * @param {() => void} props.onRetry
 */
export default function NoStorageYet({ title, keeps, container, onRetry }) {
  return (
    <EmptyState
      icon={Database}
      title={title}
      onRetry={onRetry}
      description={
        <>
          {keeps} in its own Cosmos DB container, <code>{container}</code>, which is created by a
          Terraform apply. In{' '}
          <a href={RUNS_URL} target="_blank" rel="noopener noreferrer" className="underline">
            HCP Terraform (opens in a new tab)
          </a>
          , open the latest run for the main branch, check that it adds the <code>{container}</code>{' '}
          container and changes or destroys nothing else, then confirm it. When it has applied,
          press Try again.
        </>
      }
    />
  );
}
