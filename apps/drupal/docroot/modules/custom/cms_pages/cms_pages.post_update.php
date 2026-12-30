<?php

/**
 * @file
 * Post updates for CMS Pages.
 */

declare(strict_types=1);

use Drupal\canvas\Entity\JavaScriptComponent;
use Drupal\Core\Config\FileStorage;
use Drupal\Core\Entity\Entity\EntityFormDisplay;
use Drupal\Core\Utility\UpdateException;
use Drupal\image\Entity\ImageStyle;

/**
 * Expose the article card crop to GraphQL and Canvas on installed sites.
 */
function cms_pages_post_update_article_card_style(): void {
  $recipe = new FileStorage(DRUPAL_ROOT . '/../recipes/next-hydra-base/config');
  $style = $recipe->read('image.style.article_card');
  if (!$style) {
    throw new UpdateException('The article card image style is missing from the base recipe.');
  }

  \Drupal::service('module_installer')->install(['focal_point', 'graphql_compose_image_style']);
  if (!ImageStyle::load('article_card')) {
    ImageStyle::create($style)->save();
  }
  \Drupal::configFactory()->getEditable('graphql_compose.settings')
    ->set('entity_config.image_style.article_card.enabled', TRUE)
    ->save();

  // Preserve custom widgets, hidden fields and each form's field placement.
  foreach (['default', 'media_library'] as $mode) {
    $display = EntityFormDisplay::load("media.image.$mode");
    $widget = $display?->getComponent('field_media_image');
    if (($widget['type'] ?? NULL) === 'image_image') {
      $widget['type'] = 'image_focal_point';
      $display->setComponent('field_media_image', $widget)->save();
    }
  }

  // Canvas stores the field path separately from the GraphQL selection.
  $component = JavaScriptComponent::load('article-card');
  if (!$component) {
    return;
  }
  $data = $component->get('dataDependencies');
  $original = 'ℹ︎␜entity:node:article␝field_image␞␟entity␜␜entity:media:image␝field_media_image␞␟{alt↠alt,height↠height,src↠src,width↠width}';
  $key = array_search($original, $data['entityFields']['article'] ?? [], TRUE);
  if ($key !== FALSE) {
    $data['entityFields']['article'][$key] = str_replace('field_media_image', 'article_card', $original);
    // Canvas cannot infer the backing style from a computed field.
    $dependencies = $component->get('dependencies');
    $dependencies['enforced']['config'][] = 'image.style.article_card';
    $dependencies['enforced']['module'][] = 'cms_pages';
    $component->set('dependencies', $dependencies)->set('dataDependencies', $data)->save();
  }
}
