<?php

declare(strict_types=1);

namespace Drupal\cms_pages\Plugin\GraphQLCompose\FieldType;

use Drupal\canvas\Plugin\Field\FieldType\ComponentTreeItemList;
use Drupal\canvas_headless\CanvasContentSerializer;
use Drupal\Core\Cache\CacheableMetadata;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\graphql\GraphQL\Execution\FieldContext;
use Drupal\graphql_compose\Plugin\GraphQL\DataProducer\FieldProducerItemsInterface;
use Drupal\graphql_compose\Plugin\GraphQL\DataProducer\FieldProducerTrait;
use Drupal\graphql_compose\Plugin\GraphQLCompose\GraphQLComposeFieldTypeBase;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Renders a Canvas field from the exact translation and revision being queried.
 *
 * @GraphQLComposeFieldType(
 *   id = "component_tree",
 *   type_sdl = "UntypedStructuredData",
 * )
 */
final class ComponentTree extends GraphQLComposeFieldTypeBase implements FieldProducerItemsInterface {

  use FieldProducerTrait;

  protected CanvasContentSerializer $serializer;

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {
    $instance = parent::create($container, $configuration, $plugin_id, $plugin_definition);
    $instance->serializer = $container->get(CanvasContentSerializer::class);
    return $instance;
  }

  /**
   * Multiple field items form a single tree, including nested slots.
   */
  public function isMultiple(): bool {
    return FALSE;
  }

  /**
   * {@inheritdoc}
   */
  public function resolveFieldItems(FieldItemListInterface $field, FieldContext $context): array {
    if (!$field instanceof ComponentTreeItemList || $field->isEmpty()) {
      return [];
    }

    // The field producer already checked access. Reloading by ID here would
    // discard the form's unsaved values or substitute the published revision.
    $build = $field->toRenderable($field->getEntity());
    $metadata = CacheableMetadata::createFromRenderArray($build);
    [$tree] = $this->serializer->serialize($build, CanvasContentSerializer::FORMAT_JSON_RENDER, FALSE, $metadata);
    $context->addCacheableDependency($metadata);
    return [$tree];
  }

}
