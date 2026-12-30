<?php

declare(strict_types=1);

namespace Drupal\cms_pages;

use Drupal\Core\Cache\RefinableCacheableDependencyInterface;
use Drupal\Core\Cache\RefinableCacheableDependencyTrait;
use Drupal\Core\Field\FieldItemList;
use Drupal\Core\Session\AccountInterface;
use Drupal\Core\TypedData\ComputedItemListTrait;

/**
 * Exposes the same image derivative to Canvas and GraphQL Compose.
 *
 * Canvas resolves references outside GraphQL. Reuse the image producer for
 * its file access check, dimensions, URL and style cache tags.
 */
final class ArticleCardImageList extends FieldItemList implements RefinableCacheableDependencyInterface {

  use ComputedItemListTrait;
  use RefinableCacheableDependencyTrait;

  /**
   * {@inheritdoc}
   */
  public function defaultAccess($operation = 'view', ?AccountInterface $account = NULL) {
    return $this->getEntity()->get('field_media_image')->access($operation, $account, TRUE);
  }

  /**
   * {@inheritdoc}
   */
  protected function computeValue(): void {
    $image = $this->getEntity()->get('field_media_image');
    if ($image->isEmpty()) {
      return;
    }
    $file = $image->entity;
    if (!$file) {
      return;
    }
    $this->addCacheableDependency($file);
    $card = \Drupal::service('plugin.manager.graphql.data_producer')
      ->createInstance('image_derivative')
      ->resolve($file, 'article_card', $this);
    if ($card) {
      $this->list[0] = $this->createItem(0, [
        'src' => $card['url'],
        'width' => $card['width'],
        'height' => $card['height'],
        'alt' => $image->alt,
      ]);
    }
  }

}
