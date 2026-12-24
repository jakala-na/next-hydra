"use client";

import CollapsiblePanel from "@commercetools-uikit/collapsible-panel";
import DataTable from "@commercetools-uikit/data-table";
import { CheckBoldIcon } from "@commercetools-uikit/icons";
import PrimaryButton from "@commercetools-uikit/primary-button";
import Spacings from "@commercetools-uikit/spacings";
import Text from "@commercetools-uikit/text";
import { useQuery } from "@tanstack/react-query";

import { channelsQuery } from "../lib/commerce-queries";
import { useApplicationContext } from "../lib/context";
import { MainPage, PageContentWide } from "./layout";

export const OverviewScreen = () => {
  const { environment, project, user } = useApplicationContext();
  return (
    <MainPage
      title="Commerce administration"
      subtitle={`Welcome, ${user.firstName}. Your Merchant Center session is connected.`}
    >
      <PageContentWide>
        <Spacings.Stack scale="l">
          <CollapsiblePanel
            header={<CollapsiblePanel.Header>Project</CollapsiblePanel.Header>}
          >
            <dl className="mc-facts">
              <dt>Name</dt>
              <dd>{project.name}</dd>
              <dt>Project key</dt>
              <dd>
                <code>{project.key}</code>
              </dd>
              <dt>Cloud</dt>
              <dd>{environment.cloudIdentifier}</dd>
            </dl>
          </CollapsiblePanel>
          <CollapsiblePanel
            header={
              <CollapsiblePanel.Header>
                Merchant Center connection
              </CollapsiblePanel.Header>
            }
          >
            <Spacings.Stack scale="m">
              <Text.Body>
                {environment.local
                  ? "Authenticated with your Merchant Center development session."
                  : "Authenticated with your Merchant Center session cookie."}
              </Text.Body>
              <Text.Body tone="secondary">
                Open GraphQL connection to query Composable Commerce through the
                Merchant Center gateway.
              </Text.Body>
            </Spacings.Stack>
          </CollapsiblePanel>
        </Spacings.Stack>
      </PageContentWide>
    </MainPage>
  );
};

export const GraphqlScreen = () => {
  const { client, project } = useApplicationContext();
  const query = useQuery({
    queryFn: async ({ signal }) =>
      await client.query(channelsQuery, {}, { signal, target: "ctp" }),
    queryKey: ["commerce", project.key, "channels"],
  });
  return (
    <MainPage
      title="GraphQL connection"
      subtitle="A gql.tada query through the authenticated Merchant Center gateway to Composable Commerce."
      controls={
        <PrimaryButton
          label="Run query again"
          size="10"
          isDisabled={query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        />
      }
    >
      <Spacings.Stack scale="l">
        {query.isPending && <Text.Body>Loading channels…</Text.Body>}
        {query.isError && (
          <p role="alert" className="mc-error">
            {query.error.message}
          </p>
        )}
        {query.isSuccess && (
          <>
            <Spacings.Inline alignItems="center" scale="s">
              <CheckBoldIcon color="primary" />
              <Text.Body>
                Connected · {query.data.channels.count} channels returned
              </Text.Body>
            </Spacings.Inline>
            <DataTable
              rows={query.data.channels.results}
              columns={[
                {
                  key: "key",
                  label: "Channel key",
                  renderItem: (channel) => channel.key ?? channel.id,
                },
                {
                  key: "roles",
                  label: "Roles",
                  renderItem: (channel) => channel.roles.join(", "),
                },
              ]}
            />
            {query.data.channels.count === 0 && (
              <Text.Body>
                The request succeeded. This Project has no channels.
              </Text.Body>
            )}
          </>
        )}
      </Spacings.Stack>
    </MainPage>
  );
};
