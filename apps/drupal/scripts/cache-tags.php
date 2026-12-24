<?php

/**
 * @file
 * Connects menu and media invalidation to the starter's article frontend.
 */

declare(strict_types=1);

use Drupal\next\Entity\NextEntityTypeConfig;

$article = NextEntityTypeConfig::load('node.article');
if (!$article || $article->getSiteResolver()?->getPluginId() !== 'site_selector' || empty($article->getConfiguration()['sites'])) {
  throw new RuntimeException('Configure the frontend for articles before enabling menu and media revalidation.');
}

$targets = [
  'menu_link_content.menu_link_content' => ['additional_tags' => 'menu'],
  'metatag_defaults.metatag_defaults' => [],
  'media.image' => [],
  'media.video' => [],
  'media.document' => [],
];
foreach ($targets as $id => $extra) {
  // Respect site-specific configuration when rerunning after an upgrade.
  if (NextEntityTypeConfig::load($id)) {
    continue;
  }
  [$entity_type, $bundle] = explode('.', $id);
  if (!isset(\Drupal::service('entity_type.bundle.info')->getBundleInfo($entity_type)[$bundle])) {
    continue;
  }
  NextEntityTypeConfig::create([
    'id' => $id,
    'site_resolver' => 'site_selector',
    'configuration' => $article->getConfiguration(),
    'draft_enabled' => FALSE,
    'revalidator' => 'cache_tag',
    'revalidator_configuration' => $extra + [
      'entity_tag' => TRUE,
      'entity_list_tag' => TRUE,
    ],
  ])->save();
}
