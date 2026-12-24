<?php

declare(strict_types=1);

namespace Drupal\cms_navigation\GraphQL;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Menu\MenuLinkTreeInterface;
use Drupal\graphql\GraphQL\Execution\FieldContext;
use Drupal\graphql\Plugin\GraphQL\DataProducer\Menu\MenuLinks;
use Drupal\system\MenuInterface;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Resolves imported locale menus while preserving native starter-menu fallback.
 */
final class LocalizedMenuLinks extends MenuLinks {

  /**
   * Constructs the locale menu resolver.
   */
  public function __construct(array $configuration, $plugin_id, $plugin_definition, MenuLinkTreeInterface $menu_link_tree, protected EntityTypeManagerInterface $entityTypeManager) {
    parent::__construct($configuration, $plugin_id, $plugin_definition, $menu_link_tree);
  }

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition) {
    return new static($configuration, $plugin_id, $plugin_definition, $container->get('menu.link_tree'), $container->get('entity_type.manager'));
  }

  /**
   * {@inheritdoc}
   */
  public function resolve(MenuInterface $menu, FieldContext $context) {
    $context->addCacheableDependency($menu);
    if (in_array($menu->id(), ['main', 'footer'], TRUE)) {
      $language = $context->getContextLanguage() ?: $menu->getThirdPartySetting('cms_navigation', 'default_language');
      $locales = $menu->getThirdPartySetting('cms_navigation', 'locales', []);
      if (isset($locales[$language])) {
        $localized = $this->entityTypeManager->getStorage('menu')->load($locales[$language]);
        if ($localized && $localized->access('view')) {
          $context->addCacheableDependency($localized);
          return parent::resolve($localized, $context);
        }
      }
    }
    return parent::resolve($menu, $context);
  }

}
