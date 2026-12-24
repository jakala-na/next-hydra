<?php

/**
 * Applies one provider-owned CMS operation in a bootstrapped Drush process.
 *
 * Input is JSON on stdin; only non-secret resource identities go to stdout.
 */
$input = json_decode(stream_get_contents(STDIN), TRUE, 512, JSON_THROW_ON_ERROR);
$task = $input['task'];
$manager = \Drupal::entityTypeManager();
if ($task['phase'] === 'identity') {
  if (!\Drupal::moduleHandler()->moduleExists('cms_navigation')) {
    throw new \RuntimeException('The Drupal baseline requires cms_navigation. Enable it with Drush before importing content.');
  }
  echo json_encode(['cmsContent' => ['key' => 'site', 'id' => \Drupal::config('system.site')->get('uuid')]]) . PHP_EOL;
  return;
}
$profile = $input['profile'];
$model = $profile['model'];
$langcodes = $input['langcodes'];
$language = static function (string $locale) use ($langcodes): string {
  if (!isset($langcodes[$locale])) {
    throw new \RuntimeException('No Drupal language mapping for ' . $locale);
  }
  return $langcodes[$locale];
};
$uuid = static function (string $kind, string $key) use ($model): string {
  $hash = hash('sha256', 'cms-content:' . $model['key'] . ':' . $kind . ':' . $key);
  return substr($hash, 0, 8) . '-' . substr($hash, 8, 4) . '-5' . substr($hash, 13, 3) . '-a' . substr($hash, 17, 3) . '-' . substr($hash, 20, 12);
};
$load = static function (string $type, string $uuid) use ($manager) {
  return current($manager->getStorage($type)->loadByProperties(['uuid' => $uuid])) ?: NULL;
};
$entry = NULL;
foreach ($profile['entries'] as $candidate) {
  if ($candidate['key'] === $task['sourceKey'] && $candidate['locale'] === ($task['locale'] ?? NULL)) {
    $entry = $candidate;
    break;
  }
}
$rich_text = static function (array $body): string {
  $html = '';
  foreach ($body as $block) {
    $tag = $block['type'] === 'heading' ? 'h' . ($block['level'] ?? 2) : 'p';
    $text = '';
    foreach ($block['children'] as $span) {
      $value = htmlspecialchars($span['text'], ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
      foreach ($span['marks'] ?? [] as $mark) {
        $value = $mark === 'bold' ? '<strong>' . $value . '</strong>' : '<em>' . $value . '</em>';
      }
      $text .= $value;
    }
    $html .= '<' . $tag . '>' . $text . '</' . $tag . '>';
  }
  return $html;
};
$link_path = static function (array $link, string $locale) use ($profile): string {
  if (isset($link['url'])) {
    return $link['url'];
  }
  foreach ($profile['entries'] as $entry) {
    if ($entry['key'] === $link['entryKey'] && $entry['locale'] === $locale) {
      return $entry['path'];
    }
  }
  throw new \RuntimeException('Unknown content link.');
};
$uri = static fn(string $path): string => (str_starts_with($path, '/') || str_starts_with($path, '#')) ? 'internal:' . $path : $path;
$reference = ['key' => $task['key'], 'id' => $task['sourceKey']];
switch ($task['phase']) {
  case 'assets':
    $asset = current(array_filter($profile['assets'], static fn(array $asset): bool => $asset['key'] === $task['sourceKey']));
    $bytes = isset($input['upload']) ? base64_decode($input['upload'], TRUE) : (string) \Drupal::httpClient()->get($asset['source'])->getBody();
    if ($bytes === FALSE) {
      throw new \RuntimeException('Could not read content asset.');
    }
    $extension = pathinfo(parse_url($asset['source'], PHP_URL_PATH), PATHINFO_EXTENSION) ?: 'bin';
    $directory = 'public://cms-content/' . $model['key'];
    \Drupal::service('file_system')->prepareDirectory($directory, \Drupal\Core\File\FileSystemInterface::CREATE_DIRECTORY);
    $file = \Drupal::service('file.repository')->writeData($bytes, $directory . '/' . $asset['key'] . '.' . $extension, \Drupal\Core\File\FileExists::Replace);
    $media = $load('media', $uuid('asset', $asset['key'])) ?? $manager->getStorage('media')->create([
      'uuid' => $uuid('asset', $asset['key']), 'bundle' => 'image', 'name' => $asset['key'], 'langcode' => $language($model['defaultLocale']), 'status' => TRUE,
    ]);
    foreach ($asset['alt'] as $locale => $alt) {
      $code = $language($locale);
      $translation = $media->hasTranslation($code) ? $media->getTranslation($code) : $media->addTranslation($code);
      $translation->set('field_media_image', ['target_id' => $file->id(), 'alt' => $alt]);
    }
    $media->save();
    $reference['id'] = 'media:' . $media->id();
    break;

  case 'content':
  case 'publication':
    $type = $entry['type'] === 'article' ? 'node' : 'canvas_page';
    $entity = NULL;
    $tracked = $input['dependencies']['entry'] ?? $input['previous']['id'] ?? NULL;
    if ($tracked) {
      [$tracked_type, $tracked_id] = explode(':', $tracked, 2);
      if ($tracked_type !== $type) {
        throw new \RuntimeException('Tracked content identity has a different entity type.');
      }
      $entity = $manager->getStorage($type)->load($tracked_id);
      if (!$entity) {
        throw new \RuntimeException('Tracked content entity no longer exists: ' . $tracked);
      }
    }
    $entity ??= $load($type, $uuid($type, $entry['key']));
    // Adopt by the default-locale route once; SDK tracking binds every translation.
    if (!$entity) {
      $base = current(array_filter($profile['entries'], static fn(array $row): bool => $row['key'] === $entry['key'] && $row['locale'] === $model['defaultLocale']));
      $alias = $base['path'] === '/' ? \Drupal::config('system.site')->get('page.front') : $base['path'];
      $path = \Drupal::service('path_alias.manager')->getPathByAlias($alias, $language($model['defaultLocale']));
      if (preg_match($type === 'node' ? '#^/node/(\d+)$#' : '#^/page/(\d+)$#', $path, $match)) {
        $entity = $manager->getStorage($type)->load($match[1]);
      }
    }
    $entity ??= $manager->getStorage($type)->create([
      'uuid' => $uuid($type, $entry['key']), 'type' => $entry['type'] === 'article' ? 'article' : NULL,
      'title' => $entry['title'], 'langcode' => $language($model['defaultLocale']), 'status' => FALSE, 'page_variant' => 'site',
    ]);
    $code = $language($entry['locale']);
    $translation = $entity->hasTranslation($code) ? $entity->getTranslation($code) : $entity->addTranslation($code, ['title' => $entry['title']]);
    $translation->set('title', $entry['title']);
    if ($entry['path'] !== '/') {
      $translation->set('path', ['alias' => $entry['path'], 'langcode' => $code]);
    }
    if ($task['phase'] === 'content') {
      if ($type === 'node') {
        $translation->set('field_summary', $entry['summary']);
        $translation->set('body', ['value' => $rich_text($entry['body']), 'format' => 'basic_html']);
        if (isset($entry['imageKey'])) {
          $media = $manager->getStorage('media')->load(explode(':', $input['dependencies']['assets'][$entry['imageKey']])[1]);
          $translation->set('field_image', ['target_id' => $media->id()]);
        }
        else {
          $translation->set('field_image', []);
        }
      }
      else {
        $components = [];
        $component = static function (string $key, string $name, array $inputs, ?string $parent = NULL, ?string $slot = NULL) use ($manager, $uuid, $entry): array {
          $definition = $manager->getStorage('component')->load('js.' . $name);
          if (!$definition) {
            throw new \RuntimeException('Canvas component is not installed: js.' . $name);
          }
          return [
            'uuid' => $uuid('block-' . $entry['key'], $key), 'component_id' => 'js.' . $name,
            'component_version' => $definition->getActiveVersion(), 'inputs' => $inputs,
            'parent_uuid' => $parent, 'slot' => $slot,
          ];
        };
        foreach ($entry['blocks'] as $block) {
          if ($block['type'] === 'hero') {
            $props = ['title' => $block['title'], 'tagline' => $block['tagline'] ?? ''];
            foreach ($block['links'] ?? [] as $index => $link) {
              $prefix = $index === 0 ? 'primaryCta' : 'secondaryCta';
              $props[$prefix . 'Label'] = $link['label'];
              $props[$prefix . 'Url'] = ['uri' => $uri($link_path($link, $entry['locale'])), 'options' => []];
            }
            if (isset($block['imageKey'])) {
              $media = $manager->getStorage('media')->load(explode(':', $input['dependencies']['assets'][$block['imageKey']])[1]);
              $props['image'] = ['target_id' => $media->id()];
            }
            $hero = $component($block['key'], 'hero', $props);
            $components[] = $hero;
            if (!empty($block['body'])) {
              $components[] = $component($block['key'] . '-body', 'rich-text', ['html' => ['value' => $rich_text($block['body']), 'format' => 'canvas_html_block']], $hero['uuid'], 'content');
            }
          }
          elseif ($block['type'] === 'rich-text') {
            $components[] = $component($block['key'], 'rich-text', ['html' => ['value' => $rich_text($block['body']), 'format' => 'canvas_html_block']]);
          }
          else {
            $components[] = $component($block['key'], 'product-collection', [
              'title' => $block['title'],
              ...(isset($block['categoryKey']) ? ['categoryId' => $input['dependencies']['categories'][$block['categoryKey']]] : []),
              'limit' => $block['limit'], 'description' => strip_tags($rich_text($block['body'] ?? [])),
            ]);
          }
        }
        $translation->set('page_variant', 'site');
        $translation->setComponentTree($components);
      }
    }
    if ($task['phase'] === 'publication') {
      $translation->set('status', $entry['published']);
    }
    $entity->save();
    if ($entry['path'] === '/' && $entry['locale'] === $model['defaultLocale']) {
      \Drupal::configFactory()->getEditable('system.site')->set('page.front', '/' . $entity->toUrl('canonical')->getInternalPath())->save();
    }
    $reference['id'] = $type . ':' . $entity->id();
    break;

  case 'navigation':
    $menu = current(array_filter($profile['navigation'], static fn(array $menu): bool => $menu['locale'] === $task['locale']));
    $code = $language($menu['locale']);
    $write_menu = static function (string $location, array $items) use ($manager, $uuid, $load, $menu, $code, $link_path, $uri, $language, $model): string {
      $menu_name = 'cms_' . $location . '_' . str_replace('-', '_', $code);
      $native_menu = $manager->getStorage('menu')->load($menu_name) ?? $manager->getStorage('menu')->create([
        'id' => $menu_name, 'label' => ucfirst($location) . ' navigation (' . $code . ')', 'langcode' => $code,
      ]);
      $native_menu->save();
      $ids = [];
      $save_link = static function (array $link, string $key, int $weight, string $parent = '') use ($manager, $uuid, $load, $menu, $code, $menu_name, $link_path, $uri, &$ids) {
        $id = $uuid('menu-' . $menu['locale'], $key);
        $entity = $load('menu_link_content', $id) ?? $manager->getStorage('menu_link_content')->create([
          'uuid' => $id, 'menu_name' => $menu_name, 'langcode' => $code,
        ]);
        $entity->set('title', $link['label']);
        $entity->set('link', ['uri' => $uri($link_path($link, $menu['locale']))]);
        $entity->set('weight', $weight)->set('parent', $parent)->set('enabled', TRUE);
        $entity->save();
        $ids[] = $entity->id();
        return 'menu_link_content:' . $id;
      };
      foreach ($items as $index => $item) {
        $parent = $save_link($item['link'], $location . '-' . $index, $index);
        foreach ($item['children'] ?? [] as $child_index => $child) {
          $save_link($child, $location . '-' . $index . '-' . $child_index, $child_index, $parent);
        }
      }
      $storage = $manager->getStorage('menu_link_content');
      $old = array_filter($storage->loadByProperties(['menu_name' => $menu_name]), static fn($entity): bool => !in_array($entity->id(), $ids, FALSE));
      $storage->delete($old);
      $base_menu = $manager->getStorage('menu')->load($location);
      $locales = $base_menu->getThirdPartySetting('cms_navigation', 'locales', []);
      $locales[$code] = $menu_name;
      $base_menu->setThirdPartySetting('cms_navigation', 'locales', $locales)
        ->setThirdPartySetting('cms_navigation', 'default_language', $language($model['defaultLocale']))->save();
      return $menu_name;
    };
    $reference['id'] = $write_menu('main', $menu['items']);
    if (isset($menu['footerItems'])) {
      $write_menu('footer', $menu['footerItems']);
    }
    $site_values = array_intersect_key($menu, array_flip(['brandName', 'footerDescription']));
    if ($site_values) {
      $site = $menu['locale'] === $model['defaultLocale']
        ? \Drupal::configFactory()->getEditable('system.site')
        : \Drupal::languageManager()->getLanguageConfigOverride($code, 'system.site');
      foreach (['brandName' => 'name', 'footerDescription' => 'slogan'] as $field => $setting) {
        if (isset($site_values[$field])) {
          $site->set($setting, $site_values[$field]);
        }
      }
      $site->save();
    }
    break;

  case 'announcements':
    $announcement = current(array_filter($profile['announcements'], static fn(array $item): bool => $item['locale'] === $task['locale']));
    $variant = $manager->getStorage('page_variant')->load('site');
    if (!$variant) {
      throw new \RuntimeException('The site Canvas page template is not installed.');
    }
    $tree = $variant->getComponentTree()->getValue();
    foreach ($tree as &$item) {
      if ($item['component_id'] === 'js.announcement') {
        $item['inputs'] = [
          'message' => $announcement['enabled'] ? $announcement['message'] : '',
          'linkLabel' => $announcement['link']['label'],
          'linkUrl' => ['uri' => $uri($link_path($announcement['link'], $announcement['locale'])), 'options' => []],
        ];
      }
    }
    unset($item);
    if ($announcement['locale'] === $model['defaultLocale']) {
      $variant->setComponentTree($tree);
      $variant->save();
    }
    else {
      \Drupal::languageManager()->getLanguageConfigOverride($language($announcement['locale']), 'canvas.page_variant.site')->set('component_tree', $tree)->save();
    }
    $reference['id'] = 'site';
    break;
}
echo json_encode(['cmsContent' => $reference], JSON_THROW_ON_ERROR) . PHP_EOL;
