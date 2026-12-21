<?php

declare(strict_types=1);

namespace Drupal\cms_pages\Plugin\GraphQLCompose\EntityType;

use Drupal\graphql_compose\Plugin\GraphQLCompose\GraphQLComposeEntityTypeBase;

/**
 * Exposes Canvas pages, which GraphQL Compose has no type for.
 *
 * Their content comes from the Canvas content API.
 *
 * @GraphQLComposeEntityType(
 *   id = "canvas_page",
 *   base_fields = {
 *     "langcode" = {},
 *     "path" = {},
 *     "created" = {},
 *     "changed" = {},
 *     "status" = {},
 *     "title" = {
 *       "field_type" = "entity_label",
 *     },
 *   },
 * )
 */
class CanvasPage extends GraphQLComposeEntityTypeBase {

}
